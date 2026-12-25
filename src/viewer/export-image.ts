// 导出长图：把预览（带当前主题、主题色）离屏渲染成一张 PNG，可复制到剪贴板或保存。
import { domToBlob } from 'modern-screenshot'
import { withStage } from './export-stage'
import type { StageSource } from './export-stage'
import { readFileUrlBytes } from './file-io'

/** Chrome 画布单边上限约 32767px，留余量 */
const MAX_CANVAS_SIDE = 32000
const MAX_SCALE = 2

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

/** 渲染成 PNG Blob */
export function renderMarkdownImage(src: StageSource): Promise<Blob> {
  return withStage(src, async (stage) => {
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
  })
}
