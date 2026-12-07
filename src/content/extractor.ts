// 正文智能提取：@mozilla/readability（Firefox 阅读模式同款算法）。
// Readability 会 mutate 传入 Document，必须克隆后解析，绝不碰原页面。
import { Readability } from '@mozilla/readability'

export type ExtractedArticle = { title: string; content: Element }

/** 智能提取正文。传入完整 Document；无正文返回 null */
export function extractArticle(source: Document): ExtractedArticle | null {
  const doc = source.cloneNode(true) as Document
  // 0.6.0 起 Readability 默认 serializer 返回 innerHTML 字符串；
  // 显式要求返回 DOM 节点，保证 content 始终是 Element（供下游 converter 使用）
  const article = new Readability<Element>(doc, {
    serializer: (node) => node as Element,
  }).parse()
  if (!article?.content) return null
  return { title: article.title ?? '', content: article.content }
}
