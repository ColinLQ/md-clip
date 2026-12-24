import { describe, expect, it } from 'vitest'
import { firstHeading, renderMarkdown, resolveUrl } from './markdown'
import { fileNameFromUrl, replaceExt } from './file-io'

const BASE = 'file:///Users/me/notes/doc.md'

describe('renderMarkdown', () => {
  it('渲染 GFM：标题、表格、删除线、任务列表', () => {
    const html = renderMarkdown('# 标题\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n~~删~~\n\n- [x] 完成')
    expect(html).toContain('<h1>标题</h1>')
    expect(html).toContain('<table>')
    expect(html).toContain('<del>删</del>')
    expect(html).toContain('type="checkbox"')
  })

  it('消毒脚本与事件属性', () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\n<img src="x.png" onerror="alert(1)">')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onerror')
  })

  it('相对图片按源文件目录补全为 file:// 地址', () => {
    const html = renderMarkdown('![图](img/a.png)', { baseUrl: BASE })
    expect(html).toContain('src="file:///Users/me/notes/img/a.png"')
  })

  it('外部链接新标签打开，锚点保持原样', () => {
    const html = renderMarkdown('[外](https://example.com) [内](#sec)')
    expect(html).toMatch(/href="https:\/\/example\.com\/?" target="_blank" rel="noopener noreferrer"/)
    expect(html).toContain('href="#sec"')
  })

  it('已知语言的代码块会高亮', () => {
    const html = renderMarkdown('```js\nconst a = 1\n```')
    expect(html).toContain('hljs-keyword')
  })
})

describe('工具函数', () => {
  it('resolveUrl 不改动绝对地址', () => {
    expect(resolveUrl('https://x.com/a.png', BASE)).toBe('https://x.com/a.png')
    expect(resolveUrl('data:image/png;base64,AA', BASE)).toBe('data:image/png;base64,AA')
    expect(resolveUrl('../b.png', BASE)).toBe('file:///Users/me/b.png')
  })
  it('fileNameFromUrl 解码中文文件名', () => {
    expect(fileNameFromUrl('file:///Users/me/%E7%AC%94%E8%AE%B0.md')).toBe('笔记.md')
  })
  it('replaceExt / firstHeading', () => {
    expect(replaceExt('笔记.md', '.docx')).toBe('笔记.docx')
    expect(firstHeading('前言\n\n# 第一章 #\n## 小节')).toBe('第一章')
  })
})
