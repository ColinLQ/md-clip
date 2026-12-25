// 导出长图：把预览（带当前主题、主题色）离屏渲染成一张 PNG，可复制到剪贴板或保存。
import { domToBlob } from 'modern-screenshot'
import { readFileUrlBytes } from './file-io'

/** Chrome 画布单边上限约 32767px，留余量 */
const MAX_CANVAS_SIDE = 32000
const MAX_SCALE = 2
/** 等图片加载的上限，加载不出的图片留空 */
const IMAGE_WAIT_MS = 10_000

export type ImageSource = {
  /** 已消毒的渲染结果 */
  html: string
  theme: string
  /** 行内样式（主题色变量），与预览区一致 */
  style?: Record<string, string>
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
}

/** fetch 读不了 file://，本地图片改用 XHR 读成 data URL */
async function fetchLocalImage(url: string): Promise<string | false> {
  if (!url.startsWith('file:')) return false
  try {
    const ext = new URL(url).pathname.split('.').pop()?.toLowerCase() ?? ''
    const type = IMAGE_MIME[ext] ?? 'application/octet-stream'
    return await blobToDataUrl(new Blob([(await readFileUrlBytes(url)).slice()], { type }))
  } catch {
    return false
  }
}

/** 渲染成 PNG Blob。舞台放在 0×0 的裁剪容器里：参与排版但不可见 */
export async function renderMarkdownImage(src: ImageSource): Promise<Blob> {
  const holder = document.createElement('div')
  holder.className = 'export-holder'
  const stage = document.createElement('div')
  stage.className = 'export-stage theme-surface'
  stage.dataset.theme = src.theme
  for (const [k, v] of Object.entries(src.style ?? {})) stage.style.setProperty(k, v)
  const article = document.createElement('article')
  article.className = 'markdown-body'
  article.innerHTML = src.html
  stage.append(article)
  holder.append(stage)
  document.body.append(holder)
  try {
    // 渲染结果里的图片是 loading=lazy，离屏舞台中靠下的图片永远不会开始加载，必须改为立即加载
    const images = [...article.querySelectorAll('img')]
    for (const img of images) img.loading = 'eager'
    const timeout = new Promise((r) => setTimeout(r, IMAGE_WAIT_MS))
    await Promise.race([Promise.all(images.map((img) => img.decode().catch(() => undefined))), timeout])
    const { width, height } = stage.getBoundingClientRect()
    const scale = Math.min(MAX_SCALE, MAX_CANVAS_SIDE / Math.max(width, height))
    const blob = await domToBlob(stage, {
      scale,
      type: 'image/png',
      fetchFn: fetchLocalImage,
      maximumCanvasSize: MAX_CANVAS_SIDE,
    })
    if (!blob) throw new Error('生成图片失败')
    return blob
  } finally {
    holder.remove()
  }
}
