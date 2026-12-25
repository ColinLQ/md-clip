// 从预览区读出当前主题（含主题色）实际生效的颜色，转成 #rrggbb 给 Word 导出用
import type { DocxPalette } from './export-docx'

/** 把任意 CSS 颜色解析成 #rrggbb（借助 canvas；半透明按白底混合） */
export function toHex(color: string): string | null {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 1, 1)
  ctx.fillStyle = '#000'
  ctx.fillStyle = color // 无效颜色会被忽略，保持 #000
  if (ctx.fillStyle === '#000000' && !/^(#000|#000000|black|rgb\(0, 0, 0\))$/i.test(color.trim())) return null
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
}

/** 在主题容器里放一个探针，让浏览器把 var() / color-mix() 解析成真实颜色 */
function resolveVar(container: HTMLElement, name: string, fallback: string): string {
  const probe = document.createElement('span')
  probe.style.cssText = `position:absolute;visibility:hidden;color:var(${name})`
  container.append(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return toHex(color) ?? fallback
}

const firstFamily = (list: string): string => list.split(',')[0].trim().replace(/^['"]|['"]$/g, '') || 'Calibri'

export function readPalette(container: HTMLElement): DocxPalette {
  const body = container.querySelector<HTMLElement>('.markdown-body') ?? container
  const v = (name: string, fallback: string) => resolveVar(container, name, fallback)
  const headingEl = body.querySelector('h1, h2, h3')
  return {
    heading: v('--md-heading', '#1f2328'),
    accent: v('--md-accent', '#0969da'),
    link: v('--md-link', '#0969da'),
    quote: v('--md-quote-fg', '#57606a'),
    quoteBorder: v('--md-quote-border', '#d0d7de'),
    codeBg: v('--md-pre-bg', '#f6f8fa'),
    codeFg: v('--md-pre-fg', '#1f2328'),
    thBg: v('--md-th-bg', '#f6f8fa'),
    thFg: v('--md-th-fg', '#1f2328'),
    border: v('--md-border', '#d0d7de'),
    fontBody: firstFamily(getComputedStyle(body).fontFamily),
    fontHeading: firstFamily(headingEl ? getComputedStyle(headingEl).fontFamily : getComputedStyle(body).fontFamily),
  }
}
