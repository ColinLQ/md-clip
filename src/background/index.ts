// background：popup/快捷键 → content 的统一转发与按需注入；本地 .md 文件 → 编辑器页面。
// 先尝试发消息；未注入（Receiving end does not exist）→ executeScript 注入后重试；
// 受限页（chrome:// 等）注入失败 → 注入独立函数弹出「此页面不支持」。
import contentScript from '../content/index?script'
import { VIEWER_PATH, localDocKey } from '../shared/messages'
import type { ContentCommand, Message, MessageMap, MessageResponse } from '../shared/messages'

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

/** 本地 .md 文件：原文暂存到 session 存储，把该标签页切换到编辑器渲染 */
async function openLocalMarkdown(
  tabId: number,
  payload: MessageMap['OPEN_LOCAL_MARKDOWN'],
): Promise<MessageResponse> {
  const id = crypto.randomUUID()
  await chrome.storage.session.set({ [localDocKey(id)]: payload })
  const query = new URLSearchParams({ doc: id, src: payload.url })
  await chrome.tabs.update(tabId, { url: chrome.runtime.getURL(`${VIEWER_PATH}?${query}`) })
  return { ok: true, data: null }
}

chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
  let task: Promise<MessageResponse>
  switch (message.type) {
    case 'COPY_ARTICLE':
      // popup 路径：popup 持有焦点，由 popup 写剪贴板
      task = forwardToActiveTab({ type: 'COPY_ARTICLE', writeClipboard: false })
      break
    case 'TOGGLE_PICKER':
      task = forwardToActiveTab({ type: 'TOGGLE_PICKER' })
      break
    case 'OPEN_LOCAL_MARKDOWN': {
      const tabId = sender.tab?.id
      if (tabId == null) return false
      task = openLocalMarkdown(tabId, message.payload)
      break
    }
    default:
      return false
  }
  void task.then(sendResponse, (err: unknown) =>
    sendResponse({ ok: false, error: err instanceof Error ? err.message : '内部错误' }),
  )
  return true // 异步 sendResponse
})

chrome.commands.onCommand.addListener((command) => {
  if (command === 'copy-article')
    void forwardToActiveTab({ type: 'COPY_ARTICLE', writeClipboard: true }) // 快捷键路径：页面有焦点，由 content 写剪贴板
})
