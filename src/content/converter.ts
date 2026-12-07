// HTML → Markdown 纯函数封装：Turndown + GFM。
// 不修改传入 DOM（内部深克隆）；转换前剔除噪音标签、把相对 URL 转绝对。
import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'

const FILTERED_TAGS = ['script', 'style', 'noscript', 'iframe']

function createService(): TurndownService {
  const service = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
  })
  service.use(gfm)
  return service
}

const service = createService()

/** 在克隆上清理：剔除噪音标签；img src / a href 相对路径按 baseUrl 转绝对（非法 URL 原样保留） */
function prepareClone(rootEl: Element, baseUrl: string): Element {
  const clone = rootEl.cloneNode(true) as Element
  for (const tag of FILTERED_TAGS) {
    clone.querySelectorAll(tag).forEach((n) => n.remove())
  }
  for (const img of clone.querySelectorAll('img[src]')) {
    try {
      img.setAttribute('src', new URL(img.getAttribute('src')!, baseUrl).href)
    } catch { /* 非法 src 保留原样 */ }
  }
  for (const a of clone.querySelectorAll('a[href]')) {
    try {
      a.setAttribute('href', new URL(a.getAttribute('href')!, baseUrl).href)
    } catch { /* mailto: 等非 http URL 原样保留 */ }
  }
  return clone
}

/** DOM → Markdown。纯函数：不修改传入节点 */
export function convertToMarkdown(rootEl: Element, baseUrl: string): string {
  // 类型断言仅为满足 @types/turndown 的 HTMLElement 参数签名，运行时 turndown 直接遍历传入节点
  return service.turndown(prepareClone(rootEl, baseUrl) as HTMLElement)
}
