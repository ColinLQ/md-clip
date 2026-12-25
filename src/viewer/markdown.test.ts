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

describe('主题所需结构', () => {
  it('GitHub 提示块转换为 markdown-alert', () => {
    const html = renderMarkdown('> [!WARNING]\n> 价格可遮盖')
    expect(html).toContain('class="markdown-alert markdown-alert-warning"')
    expect(html).toContain('<p class="markdown-alert-title">警告</p>')
    expect(html).toContain('价格可遮盖')
    expect(html).not.toContain('[!WARNING]')
  })

  it('自带编号的标题加 numbered 标记', () => {
    const html = renderMarkdown('## 一、资料\n\n### 1.1 交付\n\n## 第二章 计划\n\n### （三）说明\n\n## 背景')
    expect(html.match(/class="numbered"/g)).toHaveLength(4)
    expect(html).toContain('<h2 data-num="3" data-num-pad="03">背景</h2>')
  })

  it('标题按层级写入章节号 data-num', () => {
    const html = renderMarkdown('## 甲\n\n### 子\n\n#### 孙\n\n### 子二\n\n## 乙\n\n### 子')
    const nums = [...html.matchAll(/<h[234] data-num="([\d.]+)"/g)].map((m) => m[1])
    expect(nums).toEqual(['1', '1.1', '1.1.1', '1.2', '2', '2.1'])
    expect(html).toContain('data-num-pad="02"')
  })

  it('普通引用不受影响', () => {
    expect(renderMarkdown('> 普通引用')).toContain('<blockquote>')
  })

  it('按二级标题分节，导语留在节外', () => {
    const html = renderMarkdown('# 标题\n\n导语\n\n## 一\n\n甲\n\n## 二\n\n乙')
    expect(html.match(/<section class="md-section">/g)).toHaveLength(2)
    expect(html).toMatch(/<p>导语<\/p>\s*<section class="md-section"><h2 data-num="1"[^>]*>一<\/h2>/)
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
