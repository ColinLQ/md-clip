// 消息协议三端（popup / background / content）共享；新增消息在此扩展
export type MessageMap = {
  COPY_ARTICLE: undefined // popup/快捷键 → background → content：提取正文并复制
  TOGGLE_PICKER: undefined // popup → background → content：进入/退出选取模式
}
export type MessageType = keyof MessageMap
export type Message = { [K in MessageType]: { type: K; payload: MessageMap[K] } }[MessageType]

// background → content 的指令载荷（chrome.tabs.sendMessage）
export type ContentCommand = { [K in MessageType]: { type: K } }[MessageType]

// 统一响应：background / content 永不抛裸异常，一律包装成 ok/error
export type MessageResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: string }
export type CopyResult = MessageResponse<{ chars: number } | { toggled: true }>

/** popup 发消息到 background。扩展已重载等异常也返回 ok:false，不抛 */
export async function sendMessage(type: MessageType): Promise<MessageResponse> {
  try {
    return (await chrome.runtime.sendMessage({ type })) as MessageResponse
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const stale = !chrome.runtime?.id || /context invalidated|message port closed/i.test(msg)
    return { ok: false, error: stale ? '扩展已重新加载，请关闭弹窗后重试' : msg }
  }
}
