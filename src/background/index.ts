// background：popup / 快捷键 / 右键菜单 → content 的统一转发与按需注入；本地 .md 文件 → 编辑器页面；
// 网页剪藏 → 在编辑器新标签页打开。
// 先尝试发消息；未注入（Receiving end does not exist）→ executeScript 注入后重试；
// 受限页（chrome:// 等）注入失败 → 注入独立函数弹出「此页面不支持」。
import contentScript from '../content/index?script'
import { LOCAL_MD_MATCHES, clipDocKey, isLocalMarkdownUrl, localDocKey, viewerUrl } from '../shared/messages'
import type { ClipDoc, ContentCommand, CopyResult, Message, MessageMap, MessageResponse } from '../shared/messages'

async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  return tab
}

/** 向当前活动标签页转发指令，返回 content 的统一响应 */
async function forwardToActiveTab(command: ContentCommand): Promise<MessageResponse> {
  const tab = await activeTab()
  if (tab?.id == null) return { ok: false, error: '没有活动标签页' }
  return forwardToTab(tab.id, command)
}

/** 向指定标签页转发指令（未注入则先注入 content script） */
async function forwardToTab(tabId: number, command: ContentCommand): Promise<MessageResponse> {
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
    // 构建出的 content script 是个加载器，异步 import 真正的模块后才注册消息监听：
    // 注入完成时监听器可能还没就绪，稍等重试
    for (let attempt = 0; ; attempt++) {
      try {
        res = await send()
        break
      } catch {
        if (attempt >= 20) return { ok: false, error: '与页面通信失败，请刷新后重试' }
        await new Promise((r) => setTimeout(r, 25 + attempt * 25))
      }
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

const pad = (n: number) => String(n).padStart(2, '0')
const localTime = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`

/** 剪藏：提取正文 → 暂存 → 在旁边新开编辑器标签页（编辑器读取后删除暂存） */
async function clipToEditor(tab: chrome.tabs.Tab | undefined): Promise<MessageResponse> {
  if (tab?.id == null) return { ok: false, error: '没有活动标签页' }
  const res = (await forwardToTab(tab.id, { type: 'COPY_ARTICLE', writeClipboard: false })) as CopyResult
  if (!res.ok) return res
  if (!('chars' in res.data) || !res.data.markdown) return { ok: false, error: '正文为空' }
  const id = crypto.randomUUID()
  const clip: ClipDoc = {
    markdown: res.data.markdown,
    title: res.data.title ?? tab.title ?? '',
    url: res.data.url ?? tab.url ?? '',
    clippedAt: localTime(),
  }
  await chrome.storage.session.set({ [clipDocKey(id)]: clip })
  await chrome.tabs.create({ url: viewerUrl(undefined, undefined, id), index: tab.index + 1, openerTabId: tab.id })
  return { ok: true, data: { chars: res.data.chars } }
}

/** 本地 .md 文件：原文暂存到 session 存储，把该标签页切换到编辑器渲染 */
async function openLocalMarkdown(
  tabId: number,
  payload: MessageMap['OPEN_LOCAL_MARKDOWN'],
): Promise<MessageResponse> {
  const id = crypto.randomUUID()
  await chrome.storage.session.set({ [localDocKey(id)]: payload })
  await chrome.tabs.update(tabId, { url: viewerUrl(payload.url, id) })
  return { ok: true, data: null }
}

/**
 * 安装 / 更新 / 重新加载扩展时，Chrome 不会给已经打开的标签页注入 content script，
 * 所以把此刻已打开的本地 .md 标签页直接切换到编辑器（需已开启「允许访问文件网址」）。
 */
async function renderOpenLocalMarkdownTabs(): Promise<void> {
  if (!(await chrome.extension.isAllowedFileSchemeAccess())) return
  const tabs = await chrome.tabs.query({ url: LOCAL_MD_MATCHES })
  await Promise.all(
    tabs
      .filter((t) => t.id != null && isLocalMarkdownUrl(t.url))
      .map((t) => chrome.tabs.update(t.id!, { url: viewerUrl(t.url) })),
  )
}

// ---------- 右键菜单 ----------
const MENU = {
  copySelection: 'md-clip-copy-selection',
  copyArticle: 'md-clip-copy-article',
  clipToEditor: 'md-clip-clip-to-editor',
} as const

function createContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU.copySelection, title: '复制选中内容为 Markdown', contexts: ['selection'] })
    chrome.contextMenus.create({ id: MENU.copyArticle, title: '复制正文为 Markdown', contexts: ['page'] })
    chrome.contextMenus.create({ id: MENU.clipToEditor, title: '剪藏此页到 Markdown 编辑器', contexts: ['page', 'selection'] })
  })
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (tab?.id == null) return
  // 菜单点击会通过 activeTab 授权该标签页，可以注入 content script
  if (info.menuItemId === MENU.copySelection) void forwardToTab(tab.id, { type: 'COPY_SELECTION' })
  else if (info.menuItemId === MENU.copyArticle) void forwardToTab(tab.id, { type: 'COPY_ARTICLE', writeClipboard: true })
  else if (info.menuItemId === MENU.clipToEditor) void clipToEditor(tab)
})

chrome.runtime.onInstalled.addListener(() => {
  createContextMenus()
  void renderOpenLocalMarkdownTabs().catch((err: unknown) => console.warn('[md-clip] 切换已打开的 .md 标签页失败', err))
})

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
    case 'CLIP_TO_EDITOR':
      task = activeTab().then(clipToEditor)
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
  else if (command === 'clip-to-editor') void activeTab().then(clipToEditor)
})
