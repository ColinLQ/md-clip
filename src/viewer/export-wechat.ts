// 复制为带行内样式的富文本：粘贴到公众号、知乎等编辑器后保留排版。
// 这些编辑器会丢掉 class 与样式表，所以把舞台上每个元素的计算样式写成 style 属性；
// ::before / ::after 装饰转成真实的 span；代码块的换行与缩进转成 <br> 与 &nbsp;（否则会被合并）。
import { withStage } from './export-stage'
import type { StageSource } from './export-stage'

/** 会被子元素继承的属性：与父元素相同就不重复写 */
const INHERITED = [
  'color',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-indent',
  'text-transform',
  'white-space',
  'word-break',
  'overflow-wrap',
  'list-style-type',
  'list-style-position',
  'border-collapse',
]

/** 不继承的属性：取值不是初始值时才写 */
const OWN: [prop: string, skip: RegExp][] = [
  ['display', /^(inline)$/],
  ['margin-top', /^0px$/],
  ['margin-right', /^0px$/],
  ['margin-bottom', /^0px$/],
  ['margin-left', /^0px$/],
  ['padding-top', /^0px$/],
  ['padding-right', /^0px$/],
  ['padding-bottom', /^0px$/],
  ['padding-left', /^0px$/],
  ['border-top', /^0px |none/],
  ['border-right', /^0px |none/],
  ['border-bottom', /^0px |none/],
  ['border-left', /^0px |none/],
  ['border-top-left-radius', /^0px$/],
  ['border-top-right-radius', /^0px$/],
  ['border-bottom-left-radius', /^0px$/],
  ['border-bottom-right-radius', /^0px$/],
  ['background-color', /^rgba\(0, 0, 0, 0\)$/],
  ['background-image', /^none$/],
  ['background-size', /^auto$/],
  ['background-position', /^0% 0%$/],
  ['background-repeat', /^repeat$/],
  ['-webkit-background-clip', /^border-box$/],
  ['background-clip', /^border-box$/],
  ['-webkit-text-fill-color', /^$/],
  ['-webkit-text-stroke', /^0px/],
  ['box-shadow', /^none$/],
  ['text-decoration-line', /^none$/],
  ['text-decoration-color', /^$/],
  ['text-decoration-style', /^solid$/],
  ['text-underline-offset', /^auto$/],
  ['vertical-align', /^baseline$/],
  ['opacity', /^1$/],
  ['transform', /^none$/],
  ['max-width', /^none$/],
  ['overflow-x', /^visible$/],
  ['position', /^static$/],
  ['top', /^auto$/],
  ['right', /^auto$/],
  ['bottom', /^auto$/],
  ['left', /^auto$/],
  ['z-index', /^auto$/],
  ['column-count', /^auto$/],
  ['column-gap', /^normal$/],
  ['column-rule', /none/],
]

/** 这些元素保留实际宽高（图片、表格、伪元素装饰块） */
const KEEP_SIZE = new Set(['IMG', 'SVG', 'svg', 'TABLE', 'HR'])

function styleText(cs: CSSStyleDeclaration, parent: CSSStyleDeclaration | null, keepSize: boolean): string {
  const out: string[] = []
  for (const p of INHERITED) {
    const v = cs.getPropertyValue(p)
    if (v && (!parent || parent.getPropertyValue(p) !== v)) out.push(`${p}:${v}`)
  }
  for (const [p, skip] of OWN) {
    const v = cs.getPropertyValue(p)
    if (v && !skip.test(v)) out.push(`${p}:${v}`)
  }
  if (keepSize) out.push(`width:${cs.width}`, `height:${cs.height}`)
  return out.join(';').replace(/"/g, "'")
}

/** 解析伪元素的 content：拼接字符串与 attr()，不支持的（计数器、图片等）返回 null */
function pseudoText(content: string, el: Element): string | null {
  if (!content || content === 'none' || content === 'normal') return null
  let out = ''
  const re = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|attr\(([\w-]+)\)|(\S+)/g
  for (const m of content.matchAll(re)) {
    if (m[1] != null || m[2] != null) {
      out += (m[1] ?? m[2]).replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, '$1')
    } else if (m[3]) out += el.getAttribute(m[3]) ?? ''
    else return null
  }
  return out
}

function materializePseudo(src: Element, clone: Element, which: '::before' | '::after', parentCs: CSSStyleDeclaration): void {
  const cs = getComputedStyle(src, which)
  const text = pseudoText(cs.getPropertyValue('content'), src)
  if (text == null) return
  const decorative = cs.width !== 'auto' && parseFloat(cs.width) > 0
  if (!text && !decorative) return
  const span = document.createElement('span')
  span.textContent = text
  span.setAttribute('style', styleText(cs, parentCs, decorative || cs.display === 'block' || cs.position === 'absolute'))
  if (which === '::before') clone.prepend(span)
  else clone.append(span)
}

/** 代码块：空白与换行转成 &nbsp; 与 <br>，编辑器里才不会被合并 */
function preserveWhitespace(pre: Element): void {
  const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) texts.push(walker.currentNode as Text)
  for (const t of texts) {
    const lines = (t.nodeValue ?? '').replace(/\t/g, '    ').split('\n')
    const frag = document.createDocumentFragment()
    lines.forEach((line, i) => {
      if (i) frag.append(document.createElement('br'))
      if (line) frag.append(line.replace(/ /g, '\u00a0'))
    })
    t.replaceWith(frag)
  }
}

function inlineTree(src: Element, clone: Element, parentCs: CSSStyleDeclaration | null): void {
  const cs = getComputedStyle(src)
  if (src instanceof SVGElement) {
    // SVG（Mermaid 图表）内部靠自带的 <style> 与 class 着色：整体保留，只固定尺寸
    clone.setAttribute('style', `display:block;max-width:100%;width:${cs.width};height:${cs.height};margin:0 auto`)
    return
  }
  const srcChildren = [...src.children]
  const cloneChildren = [...clone.children]
  srcChildren.forEach((child, i) => inlineTree(child, cloneChildren[i], cs))
  materializePseudo(src, clone, '::before', cs)
  materializePseudo(src, clone, '::after', cs)
  clone.setAttribute('style', styleText(cs, parentCs, KEEP_SIZE.has(src.tagName)))
  clone.removeAttribute('class')
  for (const a of [...clone.attributes]) if (a.name.startsWith('data-')) clone.removeAttribute(a.name)
}

export type WechatResult = { localImages: number }

/** 生成富文本并写入剪贴板。须在用户点击后调用（ClipboardItem 接受 Promise，可先写后生成） */
export async function copyRichText(src: StageSource): Promise<WechatResult> {
  let localImages = 0
  const build = withStage(src, async (_stage, article) => {
    const clone = article.cloneNode(true) as HTMLElement
    // 与舞台上的元素一一对应地写样式（先写样式再改代码块，避免结构不一致）
    inlineTree(article, clone, null)
    for (const pre of clone.querySelectorAll('pre')) preserveWhitespace(pre)
    for (const img of clone.querySelectorAll('img')) {
      const s = img.getAttribute('src') ?? ''
      if (/^(file|blob):/.test(s)) localImages++
      img.removeAttribute('loading')
    }
    // 外层用 section 包住，正文的字体、颜色、背景随之带上
    const wrapper = document.createElement('section')
    wrapper.setAttribute('style', clone.getAttribute('style') ?? '')
    wrapper.append(...clone.childNodes)
    return wrapper
  })
  const htmlBlob = build.then((w) => new Blob([w.outerHTML], { type: 'text/html' }))
  const textBlob = build.then((w) => new Blob([w.innerText || w.textContent || ''], { type: 'text/plain' }))
  await navigator.clipboard.write([new ClipboardItem({ 'text/html': htmlBlob, 'text/plain': textBlob })])
  return { localImages }
}
