import { describe, expect, it } from 'vitest'
import { isLocalMarkdownUrl } from './messages'

describe('isLocalMarkdownUrl', () => {
  it('识别 file:// 的 Markdown 文件（含中文编码文件名、大小写后缀）', () => {
    expect(isLocalMarkdownUrl('file:///Users/colin/Downloads/AAT-%E5%AE%A2%E6%88%B7.md')).toBe(true)
    expect(isLocalMarkdownUrl('file:///C:/notes/README.MD')).toBe(true)
    expect(isLocalMarkdownUrl('file:///a/b.markdown#top')).toBe(true)
  })
  it('排除网页与其他本地文件', () => {
    expect(isLocalMarkdownUrl('https://example.com/a.md')).toBe(false)
    expect(isLocalMarkdownUrl('file:///a/b.txt')).toBe(false)
    expect(isLocalMarkdownUrl(undefined)).toBe(false)
  })
})
