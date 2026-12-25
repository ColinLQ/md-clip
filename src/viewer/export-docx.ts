// 渲染后的 HTML → Word（.docx）。图片需先下载成字节交给 docx/html（它自身不联网）。
import { Document, Packer } from 'docx'
import { htmlToContent } from 'docx/html'
import { readFileUrlBytes } from './file-io'

/** Word 里使用的主题配色（取自预览区；深色主题不传，用默认浅色） */
export type DocxPalette = {
  heading: string
  accent: string
  link: string
  quote: string
  quoteBorder: string
  codeBg: string
  codeFg: string
  thBg: string
  thFg: string
  border: string
  fontBody: string
  fontHeading: string
}

const DEFAULT_PALETTE: DocxPalette = {
  heading: '#1f2328',
  accent: '#0969da',
  link: '#0969da',
  quote: '#57606a',
  quoteBorder: '#d0d7de',
  codeBg: '#f6f8fa',
  codeFg: '#1f2328',
  thBg: '#f6f8fa',
  thFg: '#1f2328',
  border: '#d0d7de',
  fontBody: 'Calibri',
  fontHeading: 'Calibri',
}

// 只影响 Word 输出的样式：标题、链接、引用、表格、代码按主题着色
const docxCss = (p: DocxPalette): string => `
h1, h2, h3, h4, h5, h6 { color: ${p.heading}; font-family: ${p.fontHeading}; }
h2 { border-bottom: 1px solid ${p.accent}; }
a { color: ${p.link}; }
strong { color: ${p.heading}; }
pre, code { font-family: Consolas, Menlo, monospace; font-size: 10pt; color: ${p.codeFg}; }
pre { background: ${p.codeBg}; padding: 8px; }
code { background: ${p.codeBg}; }
blockquote { color: ${p.quote}; border-left: 3px solid ${p.quoteBorder}; padding-left: 10px; }
table { border-collapse: collapse; }
th, td { border: 1px solid ${p.border}; padding: 4px 8px; }
th { background: ${p.thBg}; color: ${p.thFg}; font-weight: bold; }
.hljs-keyword, .hljs-selector-tag, .hljs-type { color: #cf222e; }
.hljs-string, .hljs-regexp { color: #0a3069; }
.hljs-comment, .hljs-quote { color: #6e7781; font-style: italic; }
.hljs-number, .hljs-literal, .hljs-attr, .hljs-variable { color: #0550ae; }
.hljs-title, .hljs-function { color: #8250df; }
.hljs-built_in, .hljs-name { color: #953800; }
`

async function loadImage(src: string): Promise<Uint8Array> {
  if (src.startsWith('file:')) return readFileUrlBytes(src)
  const res = await fetch(src)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return new Uint8Array(await res.arrayBuffer())
}

/** 返回 .docx Blob 以及未能嵌入的图片数 */
export async function markdownHtmlToDocx(
  html: string,
  title: string,
  palette: DocxPalette = DEFAULT_PALETTE,
): Promise<{ blob: Blob; missingImages: number }> {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  const sources = [...new Set([...tpl.content.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? ''))]
    .filter((s) => s && !s.startsWith('data:'))

  const images: Record<string, Uint8Array> = {}
  const settled = await Promise.allSettled(sources.map(async (s) => [s, await loadImage(s)] as const))
  for (const r of settled) if (r.status === 'fulfilled') images[r.value[0]] = r.value[1]
  const missingImages = sources.length - Object.keys(images).length

  const doc = new Document({
    title,
    creator: 'md-clip',
    styles: {
      default: {
        document: {
          run: { font: { ascii: palette.fontBody, hAnsi: palette.fontBody, eastAsia: 'Microsoft YaHei' }, size: 22 },
        },
      },
    },
    sections: [{ children: [...htmlToContent(html, { stylesheet: docxCss(palette), images })] }],
  })
  return { blob: await Packer.toBlob(doc), missingImages }
}
