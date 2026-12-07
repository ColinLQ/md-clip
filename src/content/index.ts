// content script 入口：由 background 按需 executeScript 注入。
// 双注入保护：window 标记，重复 executeScript 不会重复注册监听器。
import { copyToClipboard } from './clipboard'
import { convertToMarkdown } from './converter'
import { extractArticle } from './extractor'
import { isPicking, startPicker, stopPicker } from './picker'
import { showToast } from './toast'
import type { ContentCommand, CopyResult } from '../shared/messages'

declare global {
  interface Window {
    __mdClipLoaded?: boolean
  }
}

/** 提取正文 → 转 MD → （可选）写剪贴板 → toast。全程包装成 CopyResult，不抛 */
async function copyArticle(writeClipboard: boolean): Promise<CopyResult> {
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
    if (!writeClipboard) {
      // popup 路径：页面 document 失焦，content 写剪贴板必被拒；返回文本由 popup（持有焦点）写入
      return { ok: true, data: { chars: md.length, markdown: md } }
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

/** 进入/退出选取模式；选中节点 → 转 MD → 复制 → toast。同步返回结果供 sendResponse */
function togglePicker(): CopyResult {
  if (isPicking()) {
    stopPicker()
    return { ok: true, data: { active: false } }
  }
  showToast('选取模式：点击节点复制，Esc 退出')
  startPicker((el) => {
    try {
      const md = convertToMarkdown(el, location.href)
      if (!md.trim()) {
        showToast('该节点没有可复制的内容', { error: true })
        return
      }
      void copyToClipboard(md).then(
        () => showToast(`已复制 ${md.length} 字`),
        (err: unknown) =>
          showToast(`复制失败：${err instanceof Error ? err.message : String(err)}`, { error: true }),
      )
    } catch (err) {
      showToast(`转换失败：${err instanceof Error ? err.message : String(err)}`, { error: true })
    }
  })
  return { ok: true, data: { active: true } }
}

function handleCommand(cmd: ContentCommand, sendResponse: (r: CopyResult) => void): boolean {
  if (cmd.type === 'COPY_ARTICLE') {
    void copyArticle(cmd.writeClipboard).then(sendResponse)
    return true // 异步 sendResponse
  }
  if (cmd.type === 'TOGGLE_PICKER') {
    sendResponse(togglePicker())
    return false
  }
  return false // 未知指令：同步关闭消息通道（TS 要求的兜底返回）
}

if (!window.__mdClipLoaded) {
  window.__mdClipLoaded = true
  chrome.runtime.onMessage.addListener((cmd: ContentCommand, _sender, sendResponse) =>
    handleCommand(cmd, sendResponse),
  )
}
