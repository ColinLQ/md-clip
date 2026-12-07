// content script 入口：由 background 按需 executeScript 注入。
// 双注入保护：window 标记，重复 executeScript 不会重复注册监听器。
import { copyToClipboard } from './clipboard'
import { convertToMarkdown } from './converter'
import { extractArticle } from './extractor'
import { showToast } from './toast'
import type { ContentCommand, CopyResult } from '../shared/messages'

declare global {
  interface Window {
    __mdClipLoaded?: boolean
  }
}

/** 提取正文 → 转 MD → 写剪贴板 → toast。全程包装成 CopyResult，不抛 */
async function copyArticle(): Promise<CopyResult> {
  try {
    const article = extractArticle(document)
    if (!article) {
      showToast('无法提取正文', { error: true })
      return { ok: false, error: '无法提取正文' }
    }
    const md = convertToMarkdown(article.content, location.href)
    if (!md.trim()) {
      showToast('正文为空', { error: true })
      return { ok: false, error: '正文为空' }
    }
    await copyToClipboard(md)
    showToast(`已复制 ${md.length} 字`)
    return { ok: true, data: { chars: md.length } }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    showToast(`复制失败：${msg}`, { error: true })
    return { ok: false, error: msg }
  }
}

function handleCommand(cmd: ContentCommand, sendResponse: (r: CopyResult) => void): boolean {
  if (cmd.type === 'COPY_ARTICLE') {
    void copyArticle().then(sendResponse)
    return true // 异步 sendResponse
  }
  return false // TOGGLE_PICKER：Task 6 接入
}

if (!window.__mdClipLoaded) {
  window.__mdClipLoaded = true
  chrome.runtime.onMessage.addListener((cmd: ContentCommand, _sender, sendResponse) =>
    handleCommand(cmd, sendResponse),
  )
}
