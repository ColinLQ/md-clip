// 最近打开的文件：本地文件句柄（打开 / 拖入 / 另存为）或 file:// 地址，最多记 12 个
import { idbGet, idbPut } from './idb'

export type RecentFile = { name: string; at: number; handle?: FileSystemFileHandle; url?: string }

const KEY = 'list'
const MAX = 12

export async function listRecent(): Promise<RecentFile[]> {
  try {
    return (await idbGet<RecentFile[]>('recent', KEY)) ?? []
  } catch {
    return []
  }
}

async function sameEntry(a: RecentFile, b: RecentFile): Promise<boolean> {
  if (a.url || b.url) return a.url === b.url
  if (!a.handle || !b.handle) return false
  try {
    return await a.handle.isSameEntry(b.handle)
  } catch {
    return false
  }
}

/** 记一条最近文件（已存在的移到最前） */
export async function addRecent(entry: Omit<RecentFile, 'at'>): Promise<RecentFile[]> {
  const item: RecentFile = { ...entry, at: Date.now() }
  const list = await listRecent()
  const kept: RecentFile[] = []
  for (const r of list) if (!(await sameEntry(r, item))) kept.push(r)
  const next = [item, ...kept].slice(0, MAX)
  await idbPut('recent', KEY, next)
  return next
}

export async function removeRecent(entry: RecentFile): Promise<RecentFile[]> {
  const list = await listRecent()
  const kept: RecentFile[] = []
  for (const r of list) if (!(await sameEntry(r, entry))) kept.push(r)
  await idbPut('recent', KEY, kept)
  return kept
}

export async function clearRecent(): Promise<void> {
  await idbPut('recent', KEY, [])
}
