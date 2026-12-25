import { describe, expect, it, vi } from 'vitest'
import { clipFileName, clipToMarkdown, isLocalMarkdownUrl, viewerUrl } from './messages'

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

describe('clipToMarkdown', () => {
  const base = { markdown: '正文第一段', title: '标题', url: 'https://example.com/a', clippedAt: '2026-12-25 10:00' }

  it('加前置信息和一级标题', () => {
    expect(clipToMarkdown(base)).toBe(
      '---\ntitle: 标题\nsource: https://example.com/a\nclipped: 2026-12-25 10:00\n---\n\n# 标题\n\n正文第一段\n',
    )
  })

  it('正文已以一级标题开头时不再加标题（标题只留在前置信息）', () => {
    const md = clipToMarkdown({ ...base, title: '标题 - 站点', markdown: '# 标题\n\n正文' })
    expect(md.match(/^# /gm)).toEqual(['# '])
    expect(md).toContain('title: 标题 - 站点')
  })

  it('标题含 YAML 特殊字符时加引号', () => {
    expect(clipToMarkdown({ ...base, title: 'Vue: 入门 #1' })).toContain('title: "Vue: 入门 #1"')
  })

  it('标题为空用默认名', () => {
    expect(clipToMarkdown({ ...base, title: '  ' })).toContain('# 未命名剪藏')
  })
})

describe('clipFileName', () => {
  it('去掉文件名非法字符并截断', () => {
    expect(clipFileName('a/b: c?')).toBe('a b c.md')
    expect(clipFileName('')).toBe('未命名剪藏.md')
    expect(clipFileName('长'.repeat(100))).toBe(`${'长'.repeat(80)}.md`)
  })
})

describe('viewerUrl', () => {
  vi.stubGlobal('chrome', { runtime: { getURL: (p: string) => `chrome-extension://id/${p}` } })
  it('按参数拼接编辑器地址', () => {
    expect(viewerUrl()).toMatch(/src\/viewer\/index\.html$/)
    const q = new URL(viewerUrl('file:///a b.md', 'x')).searchParams
    expect([q.get('src'), q.get('doc')]).toEqual(['file:///a b.md', 'x'])
    expect(viewerUrl(undefined, undefined, 'c1')).toMatch(/\?clip=c1$/)
  })
})
