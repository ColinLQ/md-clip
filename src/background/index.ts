// background：popup/快捷键 → content 的统一转发与按需注入。
// 先尝试发消息；未注入（Receiving end does not exist）→ executeScript 注入后重试；
// 受限页（chrome:// 等）注入失败 → 注入独立函数弹出「此页面不支持」。
import contentScript from '../content/index?script'
import type { ContentCommand, Message, MessageResponse } from '../shared/messages'

/** 向当前活动标签页转发指令，返回 content 的统一响应 */
async function forwardToActiveTab(command: ContentCommand): Promise<MessageResponse> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const tabId = tab?.id
  if (tabId == null) return { ok: false, error: '没有活动标签页' }

  const send = (): Promise<MessageResponse> =>
    chrome.tabs.sendMessage(tabId, command) as unknown as Promise<MessageResponse>

  let res: MessageResponse
  try {
    res = await send()
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: [contentScript] })
    } catch {
      await injectUnsupportedToast(tabId)
      return { ok: false, error: '此页面不支持（如浏览器内置页面）' }
    }
    try {
      res = await send()
    } catch {
      return { ok: false, error: '与页面通信失败，请刷新后重试' }
    }
  }
  return res
}

/** 受限页注入不了 content script，退而注入一段独立函数弹提示 */
async function injectUnsupportedToast(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (text: string) => {
        const box = document.createElement('div')
        box.textContent = text
        box.style.cssText =
          'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;' +
          'background:#c0392b;color:#fff;padding:8px 16px;border-radius:8px;font:14px/1.4 system-ui,sans-serif'
        document.body?.appendChild(box)
        setTimeout(() => box.remove(), 2000)
      },
      args: ['md-clip：此页面不支持'],
    })
  } catch { /* 提示也失败就算了 */ }
}

chrome.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
  const command: ContentCommand =
    message.type === 'COPY_ARTICLE'
      ? { type: 'COPY_ARTICLE', writeClipboard: false } // popup 路径：popup 持有焦点，由 popup 写剪贴板
      : { type: 'TOGGLE_PICKER' }
  void forwardToActiveTab(command).then(sendResponse, () =>
    sendResponse({ ok: false, error: '内部错误' }),
  )
  return true // 异步 sendResponse
})

chrome.commands.onCommand.addListener((command) => {
  if (command === 'copy-article')
    void forwardToActiveTab({ type: 'COPY_ARTICLE', writeClipboard: true }) // 快捷键路径：页面有焦点，由 content 写剪贴板
})
