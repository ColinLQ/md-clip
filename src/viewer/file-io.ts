// 本地文件读写：File System Access API（可写回原文件），不支持时降级为下载。
export const MD_TYPES: MdFilePickerType[] = [
  { description: 'Markdown 文件', accept: { 'text/markdown': ['.md', '.markdown', '.mdown', '.mkd', '.txt'] } },
]

export const isAbort = (err: unknown): boolean => err instanceof DOMException && err.name === 'AbortError'

/** 弹出文件选择框打开 Markdown；用户取消返回 null */
export async function pickMarkdownFile(): Promise<{ handle: FileSystemFileHandle; file: File } | null> {
  try {
    const [handle] = await window.showOpenFilePicker({ types: MD_TYPES, multiple: false })
    return { handle, file: await handle.getFile() }
  } catch (err) {
    if (isAbort(err)) return null
    throw err
  }
}

/** 读取 file:// 地址的原始字节并按 UTF-8 解码（扩展页面需开启「允许访问文件网址」） */
export function readFileUrl(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', url)
    xhr.responseType = 'arraybuffer'
    xhr.onload = () =>
      xhr.response instanceof ArrayBuffer
        ? resolve(new TextDecoder('utf-8').decode(xhr.response))
        : reject(new Error('读取失败'))
    xhr.onerror = () => reject(new Error('无法读取本地文件'))
    xhr.send()
  })
}

/** 读取 file:// 地址的二进制（导出 Word 时嵌入本地图片用） */
export function readFileUrlBytes(url: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', url)
    xhr.responseType = 'arraybuffer'
    xhr.onload = () =>
      xhr.response instanceof ArrayBuffer && xhr.response.byteLength > 0
        ? resolve(new Uint8Array(xhr.response))
        : reject(new Error('读取失败'))
    xhr.onerror = () => reject(new Error('无法读取本地文件'))
    xhr.send()
  })
}

/** 写回已有文件句柄（首次写入会请求写权限） */
export async function writeToHandle(handle: FileSystemFileHandle, content: Blob | string): Promise<void> {
  if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('没有写入权限')
  }
  const writable = await handle.createWritable()
  await writable.write(content)
  await writable.close()
}

/** 「另存为」：选择位置写入，返回新句柄；用户取消返回 null；不支持时降级为下载并返回 null */
export async function saveAs(
  content: Blob | string | Promise<Blob>,
  suggestedName: string,
  types: MdFilePickerType[] = MD_TYPES,
): Promise<FileSystemFileHandle | null> {
  if (!('showSaveFilePicker' in window)) {
    download(await content, suggestedName)
    return null
  }
  // 内容可以是尚未生成完的 Promise：先弹保存框（需在用户点击后立即调用），再等内容写入
  if (content instanceof Promise) content.catch(() => undefined) // 用户取消时不报未处理的拒绝
  try {
    const handle = await window.showSaveFilePicker({ suggestedName, types })
    await writeToHandle(handle, await content)
    return handle
  } catch (err) {
    if (isAbort(err)) return null
    throw err
  }
}

export function download(content: Blob | string, fileName: string): void {
  const blob = typeof content === 'string' ? new Blob([content], { type: 'text/markdown;charset=utf-8' }) : content
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** 从 file:// 地址取文件名 */
export function fileNameFromUrl(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop() || '') || '未命名.md'
  } catch {
    return '未命名.md'
  }
}

/** a.md → a.docx */
export const replaceExt = (name: string, ext: string): string => name.replace(/\.[^.\\/]*$/, '') + ext
