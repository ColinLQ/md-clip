// Markdown → 安全 HTML（可在 jsdom 中测试）：
// marked（GFM + 脚注 + 公式）解析 → DOMPurify 消毒 → 相对图片/链接补全、代码高亮、公式、Mermaid。
//
// 渲染本身是同步的。代码高亮语言、KaTeX、Mermaid 体积大，按需加载：
// 渲染时用到但还没加载的资源记进 PendingAssets，调用方 await loadAssets() 后再渲染一次即可（结果有缓存）。
import { Marked, Renderer } from 'marked'
import type { Tokens, TokenizerAndRendererExtension } from 'marked'
import markedFootnote from 'marked-footnote'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/core'
import { HLJS_ALIASES, HLJS_LOADERS } from './hljs-languages'

export type RenderOptions = {
  /** 源文件地址（如 file:///Users/me/notes/a.md），用于补全相对路径的图片和链接 */
  baseUrl?: string
  /** 相对图片的自定义解析（如通过已授权的文件夹读成 blob: 地址）；返回 undefined 则按 baseUrl 处理 */
  resolveImage?: (src: string) => string | undefined
  /** 深色主题：Mermaid 用深色配色 */
  dark?: boolean
}

/** 本次渲染用到、但尚未加载的资源 */
export type PendingAssets = { langs: Set<string>; math: Set<string>; mermaid: Set<string>; dark: boolean }
export const newPending = (dark = false): PendingAssets => ({ langs: new Set(), math: new Set(), mermaid: new Set(), dark })
export const hasPending = (p: PendingAssets): boolean => p.langs.size + p.math.size + p.mermaid.size > 0

// ---------- 缓存（键 → 渲染好的 HTML；简单的容量上限，超出时丢弃最早的） ----------
class Cache extends Map<string, string> {
  constructor(private limit: number) {
    super()
  }
  override set(key: string, value: string): this {
    if (!this.has(key) && this.size >= this.limit) this.delete(this.keys().next().value!)
    return super.set(key, value)
  }
}
const highlightCache = new Cache(800)
const mathCache = new Cache(800)
const mermaidCache = new Cache(100)
/** 加载失败的语言不再重试 */
const failedLangs = new Set<string>()

// ---------- marked 配置 ----------
type LineToken = { _line?: number }

/** 顶层块的第一个标签加上 data-line（源文件行号，从 0 起），供滚动同步与目录定位 */
function withLine(html: string, token: LineToken): string {
  return token._line == null ? html : html.replace(/^<([a-z][\w-]*)/i, `<$1 data-line="${token._line}"`)
}

const escapeAttr = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
// 源码放进属性前先编码：DOMPurify 会删掉含 --> 等字样的属性值（Mermaid 箭头就是 -->）
const encodeSource = (s: string): string => encodeURIComponent(s)
const decodeSource = (s: string | undefined): string => {
  try {
    return decodeURIComponent(s ?? '')
  } catch {
    return ''
  }
}

const mathBlock: TokenizerAndRendererExtension = {
  name: 'mathBlock',
  level: 'block',
  start: (src) => src.match(/^\$\$/m)?.index,
  tokenizer(src) {
    const m = /^\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$[ \t]*(?:\n+|$)/.exec(src)
    if (m) return { type: 'mathBlock', raw: m[0], text: m[1].trim() }
  },
  renderer: (t) => withLine(`<div class="math-block" data-tex="${encodeSource(t.text as string)}"></div>\n`, t as LineToken),
}

const mathInline: TokenizerAndRendererExtension = {
  name: 'mathInline',
  level: 'inline',
  start: (src) => src.indexOf('$'),
  // $x$：内侧不能紧挨空格、右侧不能紧跟数字，避免把「$5 和 $10」当成公式
  tokenizer(src) {
    const m = /^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/.exec(src)
    if (m) return { type: 'mathInline', raw: m[0], text: m[1] }
  },
  renderer: (t) => `<span class="math-inline" data-tex="${encodeSource(t.text as string)}"></span>`,
}

const LINE_TYPES = ['paragraph', 'heading', 'code', 'table', 'list', 'blockquote', 'hr'] as const
const lineRenderers = Object.fromEntries(
  LINE_TYPES.map((type) => [
    type,
    function (this: Renderer, token: Tokens.Generic & LineToken) {
      if (type === 'code' && /^mermaid$/i.test((token as Tokens.Code).lang ?? '')) {
        return withLine(`<div class="mermaid-block" data-src="${encodeSource((token as Tokens.Code).text)}"></div>\n`, token)
      }
      const base = Renderer.prototype[type] as (this: Renderer, t: Tokens.Generic) => string
      return withLine(base.call(this, token), token)
    },
  ]),
)

let lineOffset = 0
const marked = new Marked({ gfm: true, breaks: false })
marked.use(markedFootnote({ description: '脚注', backRefLabel: '返回正文 {0}' }))
marked.use({
  extensions: [mathBlock, mathInline],
  renderer: lineRenderers,
  hooks: {
    // 词法分析后给顶层块记下起始行号（前置元数据已剥离，由 lineOffset 补回）
    processAllTokens(tokens) {
      let line = lineOffset
      for (const t of tokens) {
        ;(t as LineToken)._line = line
        line += (t.raw.match(/\n/g) ?? []).length
      }
      return tokens
    },
  },
})

// ---------- 前置元数据（YAML front matter） ----------
const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/

/** 拆出开头的 --- 元数据块，只取简单的 key: value 行 */
export function splitFrontMatter(source: string): { meta: [string, string][]; body: string; lines: number } {
  const m = FRONT_MATTER.exec(source)
  if (!m) return { meta: [], body: source, lines: 0 }
  const meta = m[1]
    .split('\n')
    .map((l) => /^([\w\u4e00-\u9fa5][\w\u4e00-\u9fa5 .-]*?)\s*:\s*(.*)$/.exec(l))
    .filter((x): x is RegExpExecArray => !!x)
    .map((x) => [x[1], x[2].replace(/^(['"])(.*)\1$/, '$2')] as [string, string])
  return { meta, body: source.slice(m[0].length), lines: (m[0].match(/\n/g) ?? []).length }
}

function frontMatterHtml(meta: [string, string][]): string {
  if (!meta.length) return ''
  const rows = meta.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join('')
  return `<table class="md-frontmatter" data-line="0"><tbody>${rows}</tbody></table>\n`
}

// ---------- 主流程 ----------
/** 相对地址按 base 补全；绝对地址、锚点、data: 等原样返回 */
export function resolveUrl(url: string, baseUrl?: string): string {
  if (!baseUrl || !url || url.startsWith('#') || /^[a-z][a-z\d+.-]*:/i.test(url)) return url
  try {
    return new URL(url, baseUrl).href
  } catch {
    return url
  }
}

/** 相对路径（不含协议、锚点、协议相对地址） */
export const isRelativeUrl = (url: string): boolean =>
  !!url && !url.startsWith('#') && !url.startsWith('//') && !/^[a-z][a-z\d+.-]*:/i.test(url)

export function renderMarkdown(source: string, opts: RenderOptions = {}, pending = newPending(opts.dark)): string {
  const { meta, body, lines } = splitFrontMatter(source)
  lineOffset = lines
  let raw: string
  try {
    raw = frontMatterHtml(meta) + marked.parse(body, { async: false })
  } finally {
    lineOffset = 0
  }
  const tpl = document.createElement('template')
  tpl.innerHTML = DOMPurify.sanitize(raw, {
    ADD_ATTR: ['target'],
    // 允许 file: / blob: 协议，否则本地相对图片补全后会被剔除
    ALLOWED_URI_REGEXP: /^(?:(?:https?|file|blob|mailto|tel|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  })
  const root = tpl.content

  for (const img of root.querySelectorAll('img')) {
    const src = img.getAttribute('src')
    if (src) {
      const relative = isRelativeUrl(src)
      img.setAttribute('src', (relative ? opts.resolveImage?.(src) : undefined) ?? resolveUrl(src, opts.baseUrl))
      if (relative) img.setAttribute('data-src', src) // 保留原始相对路径
    }
    img.setAttribute('loading', 'lazy')
  }
  for (const a of root.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') ?? ''
    if (href.startsWith('#')) continue
    a.setAttribute('href', resolveUrl(href, opts.baseUrl))
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
  }
  highlightCode(root, pending)
  renderMath(root, pending)
  renderMermaid(root, pending)
  numberHeadings(root)
  transformAlerts(root)
  wrapSections(root)
  return tpl.innerHTML
}

// ---------- 代码高亮（语言按需加载） ----------
export const hljsLanguageName = (lang: string): string => HLJS_ALIASES[lang.toLowerCase()] ?? lang.toLowerCase()

function highlightCode(root: DocumentFragment, pending: PendingAssets): void {
  for (const code of root.querySelectorAll<HTMLElement>('pre > code')) {
    const lang = /language-([\w+#-]+)/.exec(code.className)?.[1]
    if (!lang) continue
    code.parentElement?.setAttribute('data-lang', lang) // 供主题显示语言标签
    const name = hljsLanguageName(lang)
    const text = code.textContent ?? ''
    const key = `${name}\0${text}`
    let out = highlightCache.get(key)
    if (out == null && hljs.getLanguage(name)) {
      out = hljs.highlight(text, { language: name, ignoreIllegals: true }).value
      highlightCache.set(key, out)
    }
    if (out != null) {
      code.innerHTML = out
      code.classList.add('hljs')
    } else if (HLJS_LOADERS[name] && !failedLangs.has(name)) {
      pending.langs.add(name)
    }
  }
}

// ---------- 公式（KaTeX 按需加载） ----------
function renderMath(root: DocumentFragment, pending: PendingAssets): void {
  for (const el of root.querySelectorAll<HTMLElement>('.math-inline, .math-block')) {
    const display = el.classList.contains('math-block')
    const tex = decodeSource(el.dataset.tex)
    const key = `${display ? 'D' : 'I'}${tex}`
    const out = mathCache.get(key)
    if (out != null) el.innerHTML = out
    else {
      el.textContent = display ? `$$${tex}$$` : `$${tex}$`
      el.classList.add('math-loading')
      pending.math.add(key)
    }
  }
}

// ---------- Mermaid 图表（按需加载） ----------
function renderMermaid(root: DocumentFragment, pending: PendingAssets): void {
  for (const el of root.querySelectorAll<HTMLElement>('.mermaid-block')) {
    const src = decodeSource(el.dataset.src)
    const key = `${pending.dark ? 'D' : 'L'}${src}`
    const out = mermaidCache.get(key)
    if (out != null) el.innerHTML = out
    else {
      const pre = document.createElement('pre')
      pre.className = 'mermaid-loading'
      pre.textContent = src
      el.replaceChildren(pre)
      pending.mermaid.add(key)
    }
  }
}

const errorHtml = (cls: string, message: string, source: string): string =>
  `<span class="${cls}" title="${escapeAttr(message)}">${escapeHtml(source)}</span>`

let mermaidSeq = 0
/** 加载本次渲染缺的资源并写入缓存；有新内容可显示时返回 true（调用方应重新渲染） */
export async function loadAssets(p: PendingAssets): Promise<boolean> {
  const tasks: Promise<unknown>[] = []
  for (const name of p.langs) {
    tasks.push(
      HLJS_LOADERS[name]!().then(
        (m) => hljs.registerLanguage(name, m.default),
        (err: unknown) => {
          failedLangs.add(name)
          throw err
        },
      ),
    )
  }
  if (p.math.size) {
    tasks.push(
      // 样式表随库一起按需加载（含字体，只在文档里有公式时才下载）
      Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([{ default: katex }]) => {
        for (const key of p.math) {
          const display = key[0] === 'D'
          const tex = key.slice(1)
          try {
            mathCache.set(key, katex.renderToString(tex, { displayMode: display, throwOnError: true, output: 'html' }))
          } catch (err) {
            mathCache.set(key, errorHtml('math-error', (err as Error).message ?? String(err), display ? `$$${tex}$$` : `$${tex}$`))
          }
        }
      }),
    )
  }
  if (p.mermaid.size) {
    tasks.push(
      import('mermaid').then(async ({ default: mermaid }) => {
        for (const key of p.mermaid) {
          const dark = key[0] === 'D'
          const src = key.slice(1)
          mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'default' })
          try {
            const { svg } = await mermaid.render(`md-clip-mermaid-${++mermaidSeq}`, src)
            mermaidCache.set(key, svg)
          } catch (err) {
            mermaidCache.set(key, `<pre class="mermaid-error">${errorHtml('', (err as Error).message ?? String(err), src)}</pre>`)
          }
        }
      }),
    )
  }
  const results = await Promise.allSettled(tasks)
  return results.some((r) => r.status === 'fulfilled')
}

/** 渲染并等所有按需资源加载完（导出、测试用） */
export async function renderMarkdownComplete(source: string, opts: RenderOptions = {}): Promise<string> {
  for (let i = 0; i < 3; i++) {
    const pending = newPending(opts.dark)
    const html = renderMarkdown(source, opts, pending)
    if (!hasPending(pending)) return html
    await loadAssets(pending)
  }
  return renderMarkdown(source, opts)
}

// ---------- 标题编号、提示块、分节 ----------
// 章节号写进 data-num（h2: 1，h3: 1.2，h4: 1.2.3），主题用 attr() 显示。
// 不用 CSS 计数器：导出图片时截图库会丢弃 counter()。
// 标题自带编号（1.2 / 一、/ 第三章 …）时打 .numbered，自动编号的主题据此跳过
function numberHeadings(root: DocumentFragment): void {
  const num = [0, 0, 0]
  for (const h of root.querySelectorAll('h2, h3, h4')) {
    if (h.closest('.footnotes')) continue
    const level = Number(h.tagName[1]) - 2
    num[level]++
    num.fill(0, level + 1)
    h.setAttribute('data-num', num.slice(0, level + 1).join('.'))
    if (level === 0) h.setAttribute('data-num-pad', String(num[0]).padStart(2, '0'))
    if (NUMBERED_HEADING.test(h.textContent ?? '')) h.classList.add('numbered')
  }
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
    const line = quote.getAttribute('data-line')
    if (line != null) alert.setAttribute('data-line', line)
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
    if (node instanceof HTMLElement && node.classList.contains('footnotes')) section = null // 脚注不并入最后一节
    else if (node instanceof HTMLElement && node.tagName === 'H2') {
      section = document.createElement('section')
      section.className = 'md-section'
      node.before(section)
    }
    if (section) section.append(node)
  }
}

/** 取第一个一级标题作为文档标题，没有则返回空串 */
export function firstHeading(source: string): string {
  return /^#\s+(.+?)\s*#*\s*$/m.exec(splitFrontMatter(source).body)?.[1] ?? ''
}

const CJK = /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g
/** 统计字数：中日韩字符按字计，其余按词计；不含代码块与前置元数据 */
export function countWords(source: string): number {
  const body = splitFrontMatter(source).body.replace(/^(```|~~~)[\s\S]*?^\1/gm, '')
  const cjk = body.match(CJK)?.length ?? 0
  const words = body.replace(CJK, ' ').match(/[A-Za-z0-9_'’-]+/g)?.length ?? 0
  return cjk + words
}
