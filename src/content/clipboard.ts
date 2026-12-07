// 写剪贴板：优先 Clipboard API（https 页面可用），失败降级隐藏 textarea + execCommand
export async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch { /* 降级路径 */ }

  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
  document.documentElement.appendChild(ta) // 不依赖 body 就绪
  ta.select()
  const ok = document.execCommand('copy')
  ta.remove()
  if (!ok) throw new Error('剪贴板写入失败')
}
