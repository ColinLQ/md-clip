// 渲染后的 HTML → Word（.docx）。图片需先下载成字节交给 docx/html（它自身不联网）。
import { Document, Packer } from 'docx'
import { htmlToContent } from 'docx/html'
import { readFileUrlBytes } from './file-io'

// 只影响 Word 输出的样式：代码等宽、代码块底色、引用灰色、高亮配色
const DOCX_CSS = `
pre, code { font-family: Consolas, Menlo, monospace; font-size: 10pt; }
pre { background: #f6f8fa; padding: 8px; }
blockquote { color: #57606a; border-left: 3px solid #d0d7de; padding-left: 10px; }
table { border-collapse: collapse; }
th, td { border: 1px solid #d0d7de; padding: 4px 8px; }
th { background: #f6f8fa; font-weight: bold; }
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
          run: { font: { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Microsoft YaHei' }, size: 22 },
        },
      },
    },
    sections: [{ children: [...htmlToContent(html, { stylesheet: DOCX_CSS, images })] }],
  })
  return { blob: await Packer.toBlob(doc), missingImages }
}
