// 编辑器页的 IndexedDB：存文件句柄、最近文件、已授权文件夹（这些都不能放进 localStorage）
const DB_NAME = 'md-clip'
const DB_VERSION = 2
export const STORES = ['handles', 'recent', 'folders'] as const
export type StoreName = (typeof STORES)[number]

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      for (const name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** 在一个事务里操作某个 store；fn 返回的请求结果在事务完成后返回 */
export async function withStore<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await openDb()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(store, mode)
      const req = fn(tx.objectStore(store))
      tx.oncomplete = () => resolve(req ? req.result : undefined)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export const idbGet = <T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> =>
  withStore<T>(store, 'readonly', (s) => s.get(key) as IDBRequest<T>)

export const idbPut = (store: StoreName, key: IDBValidKey, value: unknown): Promise<unknown> =>
  withStore(store, 'readwrite', (s) => s.put(value, key))

export const idbDelete = (store: StoreName, key: IDBValidKey): Promise<unknown> =>
  withStore(store, 'readwrite', (s) => s.delete(key))

/** 句柄权限：已授权直接返回 true；request 为 true 时（须在用户点击中调用）弹出授权 */
export async function ensurePermission(
  handle: FileSystemHandle,
  mode: 'read' | 'readwrite',
  request = false,
): Promise<boolean> {
  try {
    if ((await handle.queryPermission({ mode })) === 'granted') return true
    return request && (await handle.requestPermission({ mode })) === 'granted'
  } catch {
    return false
  }
}
