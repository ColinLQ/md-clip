// 文档所在文件夹的访问授权：
// 通过文件选择框打开的文档拿不到路径，相对图片（img/a.png）没法显示，粘贴的图片也没处存。
// 用户授权一次文件夹后，记在 IndexedDB 里；之后同一文件夹下的文档自动可用
// （Chrome 选了「每次访问都允许」时刷新后仍有效，否则需再点一次授权）。
import { ensurePermission, idbGet, idbPut } from './idb'

export type DocRef = { name: string; handle?: FileSystemFileHandle | null; url?: string }
/** 已授权的文件夹 + 文档所在子目录（相对该文件夹） */
export type DocFolder = { dir: FileSystemDirectoryHandle; segments: string[] }

const KEY = 'list'
const MAX = 20

async function listFolders(): Promise<FileSystemDirectoryHandle[]> {
  try {
    return (await idbGet<FileSystemDirectoryHandle[]>('folders', KEY)) ?? []
  } catch {
    return []
  }
}

async function addFolder(dir: FileSystemDirectoryHandle): Promise<void> {
  const list = await listFolders()
  const kept: FileSystemDirectoryHandle[] = []
  for (const d of list) if (!(await d.isSameEntry(dir).catch(() => false))) kept.push(d)
  await idbPut('folders', KEY, [dir, ...kept].slice(0, MAX))
}

/** file:///a/b/c.md → ['a','b'] 的最后一段 'b' */
function parentDirName(url: string): string {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean)
    return decodeURIComponent(parts[parts.length - 2] ?? '')
  } catch {
    return ''
  }
}

async function matchFolder(dir: FileSystemDirectoryHandle, doc: DocRef): Promise<DocFolder | null> {
  if (doc.handle) {
    const path = await dir.resolve(doc.handle).catch(() => null)
    return path ? { dir, segments: path.slice(0, -1) } : null
  }
  if (doc.url) {
    // file:// 文档：文件夹名与上级目录同名，且里面有同名文件，就认为是它所在的文件夹
    if (dir.name !== parentDirName(doc.url)) return null
    const exists = await dir.getFileHandle(doc.name).then(
      () => true,
      () => false,
    )
    return exists ? { dir, segments: [] } : null
  }
  return null
}

/** 找当前文档所在的、已授权（无需再弹窗）的文件夹 */
export async function findDocFolder(doc: DocRef): Promise<DocFolder | null> {
  if (!doc.handle && !doc.url) return null
  for (const dir of await listFolders()) {
    if (!(await ensurePermission(dir, 'read'))) continue
    const match = await matchFolder(dir, doc)
    if (match) return match
  }
  return null
}

/**
 * 让用户选择文档所在文件夹（须在用户点击 / 按键中调用）。
 * 选的文件夹不包含当前文档时抛错。用户取消返回 null。
 */
export async function authorizeDocFolder(doc: DocRef): Promise<DocFolder | null> {
  let dir: FileSystemDirectoryHandle
  try {
    dir = await window.showDirectoryPicker({ id: 'md-clip-doc-folder', mode: 'readwrite', startIn: doc.handle ?? undefined })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null
    throw err
  }
  const match = await matchFolder(dir, doc)
  if (!match) throw new Error(`所选文件夹里没有「${doc.name}」，请选择它所在的文件夹`)
  await addFolder(dir)
  return match
}

/** 按相对路径（可含 ./ ../ 和 %编码）读取文件夹里的文件；越出授权范围或不存在返回 null */
export async function readRelativeFile(folder: DocFolder, relPath: string): Promise<File | null> {
  const parts = relPath.split(/[?#]/)[0].split('/')
  const segments = [...folder.segments]
  for (const raw of parts.slice(0, -1)) {
    const part = decodeURIComponent(raw)
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (!segments.length) return null
      segments.pop()
    } else segments.push(part)
  }
  try {
    let dir = folder.dir
    for (const seg of segments) dir = await dir.getDirectoryHandle(seg)
    return await (await dir.getFileHandle(decodeURIComponent(parts[parts.length - 1]))).getFile()
  } catch {
    return null
  }
}

const pad = (n: number): string => String(n).padStart(2, '0')
const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }

/** 把粘贴的图片存到文档旁的 assets/ 下，返回可写进 Markdown 的相对路径 */
export async function savePastedImage(folder: DocFolder, image: Blob, docName: string): Promise<string> {
  if (!(await ensurePermission(folder.dir, 'readwrite', true))) throw new Error('没有该文件夹的写入权限')
  let dir = folder.dir
  for (const seg of folder.segments) dir = await dir.getDirectoryHandle(seg)
  const assets = await dir.getDirectoryHandle('assets', { create: true })
  const d = new Date()
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  // 去掉空格、括号等会破坏 Markdown 链接语法或文件名的字符
  const base = docName.replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|()[\]\s]+/g, '-') || 'image'
  const ext = IMAGE_EXT[image.type] ?? 'png'
  let name = `${base}-${stamp}.${ext}`
  for (let i = 2; await assets.getFileHandle(name).then(() => true, () => false); i++) name = `${base}-${stamp}-${i}.${ext}`
  const fh = await assets.getFileHandle(name, { create: true })
  const w = await fh.createWritable()
  await w.write(image)
  await w.close()
  return `assets/${name}`
}
