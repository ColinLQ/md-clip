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
    if (lang) code.parentElement?.setAttribute('data-lang', lang) // 供主题显示语言标签
    if (lang && hljs.getLanguage(lang)) {
      code.innerHTML = hljs.highlight(code.textContent ?? '', { language: lang }).value
      code.classList.add('hljs')
    }
  }
  // 章节号写进 data-num（h2: 1，h3: 1.2，h4: 1.2.3），主题用 attr() 显示。
  // 不用 CSS 计数器：导出图片时截图库会丢弃 counter()。
  // 标题自带编号（1.2 / 一、/ 第三章 …）时打 .numbered，自动编号的主题据此跳过
  const num = [0, 0, 0]
  for (const h of root.querySelectorAll('h2, h3, h4')) {
    const level = Number(h.tagName[1]) - 2
    num[level]++
    num.fill(0, level + 1)
    h.setAttribute('data-num', num.slice(0, level + 1).join('.'))
    if (level === 0) h.setAttribute('data-num-pad', String(num[0]).padStart(2, '0'))
    if (NUMBERED_HEADING.test(h.textContent ?? '')) h.classList.add('numbered')
  }
  transformAlerts(root)
  wrapSections(root)
  return tpl.innerHTML
}

const NUMBERED_HEADING = /^\s*(\d+(\.\d+)*[.、\s]|[一二三四五六七八九十百零]+[、.．]|[（(][一二三四五六七八九十\d]+[)）]|第[一二三四五六七八九十百零\d]+[章节部分篇条])/

const ALERTS: Record<string, string> = {
  NOTE: '说明',
  TIP: '提示',
  IMPORTANT: '重要',
  WARNING: '警告',
  CAUTION: '注意',
}

/** GitHub 提示块：> [!NOTE] … → <div class="markdown-alert markdown-alert-note"> */
function transformAlerts(root: DocumentFragment): void {
  for (const quote of root.querySelectorAll('blockquote')) {
    const first = quote.firstElementChild
    if (first?.tagName !== 'P') continue
    const m = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i.exec(first.innerHTML)
    if (!m) continue
    const type = m[1].toUpperCase()
    first.innerHTML = first.innerHTML.slice(m[0].length).replace(/^<br\s*\/?>\s*/i, '')
    if (!first.innerHTML.trim()) first.remove()
    const alert = document.createElement('div')
    alert.className = `markdown-alert markdown-alert-${type.toLowerCase()}`
    const title = document.createElement('p')
    title.className = 'markdown-alert-title'
    title.textContent = ALERTS[type]
    alert.append(title, ...quote.childNodes)
    quote.replaceWith(alert)
  }
}

/** 每个二级标题及其后的内容包进 <section class="md-section">，供卡片、分栏等主题排版 */
function wrapSections(root: DocumentFragment): void {
  let section: HTMLElement | null = null
  for (const node of [...root.childNodes]) {
    if (node instanceof HTMLElement && node.tagName === 'H2') {
      section = document.createElement('section')
      section.className = 'md-section'
      node.before(section)
    }
    if (section) section.append(node)
  }
}

/** 取第一个一级标题作为文档标题，没有则返回空串 */
export function firstHeading(source: string): string {
  return /^#\s+(.+?)\s*#*\s*$/m.exec(source)?.[1] ?? ''
}
