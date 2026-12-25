// 消息协议三端（popup / background / content）共享；新增消息在此扩展
export type MessageMap = {
  COPY_ARTICLE: undefined // popup/快捷键 → background → content：提取正文并复制
  TOGGLE_PICKER: undefined // popup → background → content：进入/退出选取模式
  OPEN_LOCAL_MARKDOWN: { url: string; text: string } // file:// 的 .md 页面 → background：切换到编辑器渲染
}
export type MessageType = keyof MessageMap
export type Message = { [K in MessageType]: { type: K; payload: MessageMap[K] } }[MessageType]

// background → content 的指令载荷（chrome.tabs.sendMessage）
export type ContentCommand =
  | { type: 'COPY_ARTICLE'; writeClipboard: boolean } // true=content 写剪贴板(快捷键路径,页面有焦点)；false=返回文本由 popup 写(popup 打开时页面 document 失焦,两级写入都会被拒绝)
  | { type: 'TOGGLE_PICKER' }

// 统一响应：background / content 永不抛裸异常，一律包装成 ok/error
export type MessageResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: string }
export type CopyResult = MessageResponse<{ chars: number; markdown?: string } | { active: boolean }>

/** 编辑器页面在扩展包内的路径（CRXJS 保持源码路径） */
export const VIEWER_PATH = 'src/viewer/index.html'

/** 本地 Markdown 文件的匹配规则（与 manifest content_scripts.matches 保持一致） */
export const LOCAL_MD_MATCHES = ['file:///*.md', 'file:///*.MD', 'file:///*.markdown', 'file:///*.mdown', 'file:///*.mkd']

/** 是否为 file:// 打开的 Markdown 文件 */
export const isLocalMarkdownUrl = (url?: string): boolean =>
  !!url && /^file:\/\/\/.+\.(md|markdown|mdown|mkd)$/i.test(url.split(/[?#]/)[0])

/** 编辑器页面地址：src 为本地文件地址（由编辑器自行读取），doc 为暂存原文的 id（读取失败时兜底） */
export function viewerUrl(src?: string, doc?: string): string {
  const query = new URLSearchParams()
  if (doc) query.set('doc', doc)
  if (src) query.set('src', src)
  const qs = query.toString()
  return chrome.runtime.getURL(qs ? `${VIEWER_PATH}?${qs}` : VIEWER_PATH)
}

/** 把 file:// 页面读到的原文暂存到 chrome.storage.session 的键 */
export const localDocKey = (id: string): string => `local-doc:${id}`

/** popup 发消息到 background。扩展已重载等异常也返回 ok:false，不抛 */
export async function sendMessage<K extends MessageType>(
  type: K,
  ...payload: MessageMap[K] extends undefined ? [] : [MessageMap[K]]
): Promise<MessageResponse> {
  try {
    return (await chrome.runtime.sendMessage({ type, payload: payload[0] })) as MessageResponse
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const stale = !chrome.runtime?.id || /context invalidated|message port closed/i.test(msg)
    return { ok: false, error: stale ? '扩展已重新加载，请关闭弹窗后重试' : msg }
  }
}
