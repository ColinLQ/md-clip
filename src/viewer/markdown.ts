// Markdown → 安全 HTML（纯函数，可在 jsdom 中测试）：
// marked（GFM）解析 → DOMPurify 消毒 → 代码高亮、相对图片/链接按源文件位置补全。
import { Marked } from 'marked'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/common'

const marked = new Marked({ gfm: true, breaks: false })

export type RenderOptions = {
  /** 源文件地址（如 file:///Users/me/notes/a.md），用于补全相对路径的图片和链接 */
  baseUrl?: string
}

/** 相对地址按 base 补全；绝对地址、锚点、data: 等原样返回 */
export function resolveUrl(url: string, baseUrl?: string): string {
  if (!baseUrl || !url || url.startsWith('#') || /^[a-z][a-z\d+.-]*:/i.test(url)) return url
  try {
    return new URL(url, baseUrl).href
  } catch {
    return url
  }
}

export function renderMarkdown(source: string, opts: RenderOptions = {}): string {
  const raw = marked.parse(source, { async: false })
  const tpl = document.createElement('template')
  tpl.innerHTML = DOMPurify.sanitize(raw, {
    ADD_ATTR: ['target'],
    // 允许 file: 协议，否则本地相对图片补全后会被剔除
    ALLOWED_URI_REGEXP: /^(?:(?:https?|file|mailto|tel|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  })
  const root = tpl.content

  for (const img of root.querySelectorAll('img')) {
    const src = img.getAttribute('src')
    if (src) img.setAttribute('src', resolveUrl(src, opts.baseUrl))
    img.setAttribute('loading', 'lazy')
  }
  for (const a of root.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') ?? ''
    if (href.startsWith('#')) continue
    a.setAttribute('href', resolveUrl(href, opts.baseUrl))
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
  }
  for (const code of root.querySelectorAll<HTMLElement>('pre > code')) {
    const lang = /language-([\w-]+)/.exec(code.className)?.[1]
    if (lang && hljs.getLanguage(lang)) {
      code.innerHTML = hljs.highlight(code.textContent ?? '', { language: lang }).value
      code.classList.add('hljs')
    }
  }
  return tpl.innerHTML
}

/** 取第一个一级标题作为文档标题，没有则返回空串 */
export function firstHeading(source: string): string {
  return /^#\s+(.+?)\s*#*\s*$/m.exec(source)?.[1] ?? ''
}
