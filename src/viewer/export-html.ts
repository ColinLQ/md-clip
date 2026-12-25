// 导出单个 HTML 文件：内嵌当前页面的样式（含主题、代码高亮、公式），双击即可在浏览器里查看。
import type { StageSource } from './export-stage'

/** 收集页面所有同源样式表的规则文本（扩展页面的样式都是自己打包的，可读） */
function collectCss(): string {
  const parts: string[] = []
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) {
        // 工具栏、编辑区等页面外壳的规则对导出文件无用，但混在同一份 CSS 里，按选择器粗略跳过
        if (rule instanceof CSSStyleRule && /^\.(toolbar|editor-pane|status-bar|outline|drop-hint|toast|cm-)/.test(rule.selectorText)) continue
        parts.push(rule.cssText)
      }
    } catch {
      // 跨域样式表读不到规则，跳过
    }
  }
  return parts.join('\n')
}

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 通过文件夹授权显示的图片是 blob: 临时地址，导出后失效，换回原始相对路径 */
function restoreImagePaths(html: string): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  for (const img of tpl.content.querySelectorAll('img[data-src]')) {
    if (img.getAttribute('src')?.startsWith('blob:')) img.setAttribute('src', img.getAttribute('data-src')!)
    img.removeAttribute('loading')
  }
  return tpl.innerHTML
}

export function buildStandaloneHtml(src: StageSource & { html: string }, title: string): string {
  const style = Object.entries(src.style ?? {})
    .map(([k, v]) => `${k}:${v}`)
    .join(';')
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="md-clip">
<title>${escapeHtml(title)}</title>
<style>
${collectCss()}
html, body { margin: 0; min-height: 100%; }
body > .theme-surface { min-height: 100vh; padding: 32px 16px; box-sizing: border-box; }
body > .theme-surface > .markdown-body { margin: 0 auto; }
</style>
</head>
<body>
<div class="theme-surface" data-theme="${escapeHtml(src.theme)}"${style ? ` style="${escapeHtml(style)}"` : ''}>
<article class="markdown-body">
${restoreImagePaths(src.html)}
</article>
</div>
</body>
</html>
`
}
