import { describe, expect, it } from 'vitest'
import {
  countWords,
  firstHeading,
  hasPending,
  newPending,
  renderMarkdown,
  renderMarkdownComplete,
  resolveUrl,
  splitFrontMatter,
} from './markdown'
import { fileNameFromUrl, replaceExt } from './file-io'

const BASE = 'file:///Users/me/notes/doc.md'

describe('renderMarkdown', () => {
  it('渲染 GFM：标题、表格、删除线、任务列表', () => {
    const html = renderMarkdown('# 标题\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n~~删~~\n\n- [x] 完成')
    expect(html).toContain('<h1 data-line="0">标题</h1>')
    expect(html).toContain('<table data-line="2">')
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

  it('代码高亮语言按需加载，别名可用', async () => {
    const pending = newPending()
    renderMarkdown('```ts\nconst a = 1\n```', {}, pending)
    expect([...pending.langs]).toEqual(['typescript'])
    const html = await renderMarkdownComplete('```ts\nconst a = 1\n```')
    expect(html).toContain('hljs-keyword')
    expect(html).toContain('data-lang="ts"')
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
    expect(html).toMatch(/<h2 data-line="\d+" data-num="3" data-num-pad="03">背景<\/h2>/)
  })

  it('标题按层级写入章节号 data-num', () => {
    const html = renderMarkdown('## 甲\n\n### 子\n\n#### 孙\n\n### 子二\n\n## 乙\n\n### 子')
    const nums = [...html.matchAll(/<h[234] [^>]*data-num="([\d.]+)"/g)].map((m) => m[1])
    expect(nums).toEqual(['1', '1.1', '1.1.1', '1.2', '2', '2.1'])
    expect(html).toContain('data-num-pad="02"')
  })

  it('普通引用不受影响', () => {
    expect(renderMarkdown('> 普通引用')).toContain('<blockquote data-line="0">')
  })

  it('按二级标题分节，导语留在节外', () => {
    const html = renderMarkdown('# 标题\n\n导语\n\n## 一\n\n甲\n\n## 二\n\n乙')
    expect(html.match(/<section class="md-section">/g)).toHaveLength(2)
    expect(html).toMatch(/<p data-line="2">导语<\/p>\s*<section class="md-section"><h2 [^>]*data-num="1"[^>]*>一<\/h2>/)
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

describe('扩展语法', () => {
  it('顶层块带源文件行号 data-line', () => {
    const html = renderMarkdown('# 标题\n\n段落一\n第二行\n\n- 列表\n\n```\ncode\n```')
    expect(html).toContain('<h1 data-line="0">')
    expect(html).toContain('<p data-line="2">')
    expect(html).toContain('<ul data-line="5">')
    expect(html).toContain('<pre data-line="7">')
    // 列表项里的段落不是顶层块，不加行号
    expect(renderMarkdown('- a\n\n  b')).not.toMatch(/<li>[^<]*<p data-line/)
  })

  it('前置元数据：渲染成表格，行号顺延', () => {
    const src = '---\ntitle: "笔记"\nsource: https://x.com\n---\n# 正文'
    expect(splitFrontMatter(src).meta).toEqual([['title', '笔记'], ['source', 'https://x.com']])
    const html = renderMarkdown(src)
    expect(html).toContain('class="md-frontmatter"')
    expect(html).toContain('<th>title</th><td>笔记</td>')
    expect(html).toContain('<h1 data-line="4">正文</h1>')
    expect(firstHeading(src)).toBe('正文')
  })

  it('脚注', () => {
    const html = renderMarkdown('正文[^1]\n\n[^1]: 注释内容')
    expect(html).toContain('class="footnotes"')
    expect(html).toContain('注释内容')
    expect(html).toMatch(/<sup><a[^>]+href="#footnote-1"/)
  })

  it('公式：行内与块级，货币金额不误判', async () => {
    const pending = newPending()
    const html = renderMarkdown('质能 $E=mc^2$，价格 $5 和 $10\n\n$$\n\\int_0^1 x\\,dx\n$$', {}, pending)
    expect(html).toContain('class="math-inline math-loading"')
    expect(html).toContain('class="math-block math-loading"')
    expect(html).toContain('价格 $5 和 $10')
    expect(pending.math.size).toBe(2)
    const done = await renderMarkdownComplete('$E=mc^2$')
    expect(done).toContain('class="katex"')
    const bad = await renderMarkdownComplete('$\\frac{1}{$')
    expect(bad).toContain('math-error')
  })

  it('Mermaid 代码块变为图表占位并登记待加载', () => {
    const pending = newPending(true)
    const html = renderMarkdown('```mermaid\ngraph TD; A-->B\n```', {}, pending)
    expect(html).toContain('class="mermaid-block"')
    expect(html).toContain('mermaid-loading')
    expect([...pending.mermaid]).toEqual(['Dgraph TD; A-->B'])
    expect(hasPending(pending)).toBe(true)
  })

  it('相对图片可自定义解析，并保留原始路径', () => {
    const html = renderMarkdown('![](img/a.png) ![](https://x.com/b.png)', {
      resolveImage: (src) => (src === 'img/a.png' ? 'blob:chrome-extension://x/1' : undefined),
    })
    expect(html).toContain('src="blob:chrome-extension://x/1"')
    expect(html).toContain('data-src="img/a.png"')
    expect(html).toContain('src="https://x.com/b.png"')
  })

  it('字数统计：中文按字、英文按词，不含代码块', () => {
    expect(countWords('# 你好 world\n\n```js\nconst a = 1\n```\nfoo bar')).toBe(5)
  })
})
