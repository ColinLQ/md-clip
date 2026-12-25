// 刷新后恢复：当前文档快照存 sessionStorage（按标签页、刷新保留），
// 文件句柄存 IndexedDB（sessionStorage 存不了句柄），刷新后「保存」仍能写回原文件。

export type Snapshot = {
  name: string
  text: string
  /** 上次保存 / 打开时的内容，用来判断是否有未保存修改 */
  savedText: string
  /** file:// 来源 */
  url?: string
  /** 是否有句柄存在 IndexedDB */
  hasHandle?: boolean
}

const SNAPSHOT_KEY = 'md-clip:session'
const TAB_KEY = 'md-clip:tab-id'
const DB_NAME = 'md-clip'
const STORE = 'handles'
/** 关掉的标签页留下的句柄，超过这个时间清理掉 */
const HANDLE_TTL = 7 * 24 * 3600 * 1000

export function loadSnapshot(): Snapshot | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SNAPSHOT_KEY) ?? 'null') as Snapshot | null
    return s && typeof s.text === 'string' && typeof s.savedText === 'string' && typeof s.name === 'string' ? s : null
  } catch {
    return null
  }
}

export function saveSnapshot(s: Snapshot): void {
  try {
    sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(s))
  } catch {
    // 超出存储上限（极大的文档）时放弃快照，不影响编辑
  }
}

function tabId(): string {
  let id = sessionStorage.getItem(TAB_KEY)
  if (!id) {
    id = crypto.randomUUID()
    sessionStorage.setItem(TAB_KEY, id)
  }
  return id
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req ? req.result : undefined)
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

type HandleRecord = { handle: FileSystemFileHandle; at: number }

/** 记住（或清除）本标签页的文件句柄，顺带清理过期记录 */
export async function saveHandle(handle: FileSystemFileHandle | null): Promise<void> {
  const id = tabId()
  await withStore('readwrite', (store) => {
    if (handle) store.put({ handle, at: Date.now() } satisfies HandleRecord, id)
    else store.delete(id)
    const cursorReq = store.openCursor()
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result
      if (!cursor) return
      const rec = cursor.value as HandleRecord
      if (cursor.key !== id && Date.now() - rec.at > HANDLE_TTL) cursor.delete()
      cursor.continue()
    }
  })
}

export async function loadHandle(): Promise<FileSystemFileHandle | null> {
  const rec = await withStore<HandleRecord | undefined>('readonly', (store) => store.get(tabId()))
  return rec?.handle ?? null
}

/** 已有读权限时直接读取文件最新内容；没有权限（需用户点击才能申请）返回 null */
export async function readIfPermitted(handle: FileSystemFileHandle): Promise<string | null> {
  try {
    if ((await handle.queryPermission({ mode: 'read' })) !== 'granted') return null
    return await (await handle.getFile()).text()
  } catch {
    return null
  }
}
