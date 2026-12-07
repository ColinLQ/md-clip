import { describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { convertToMarkdown } from './converter'

// 以 https://example.com/posts/hello 为 baseUrl（无尾斜杠，可验证相对路径解析）
const BASE = 'https://example.com/posts/hello'

function root(html: string): Element {
  const dom = new JSDOM(`<body><div id="c">${html}</div></body>`)
  return dom.window.document.getElementById('c')!
}

describe('convertToMarkdown', () => {
  it('标题 h1–h3 转 ATX', () => {
    expect(convertToMarkdown(root('<h1>大标题</h1><h2>二级</h2><h3>三级</h3>'), BASE))
      .toBe('# 大标题\n\n## 二级\n\n### 三级')
  })

  it('加粗/斜体/行内代码', () => {
    expect(convertToMarkdown(root('<p>有 <strong>加粗</strong> 和 <em>斜体</em> 与 <code>code</code></p>'), BASE))
      .toBe('有 **加粗** 和 _斜体_ 与 `code`')
  })

  it('链接 href 相对转绝对', () => {
    const md = convertToMarkdown(
      root('<p><a href="/tag/x">标签</a> <a href="sub/page.html">子页</a></p>'),
      BASE,
    )
    expect(md).toContain('[标签](https://example.com/tag/x)')
    expect(md).toContain('[子页](https://example.com/posts/sub/page.html)')
  })

  it('图片 src 相对转绝对', () => {
    expect(convertToMarkdown(root('<p><img src="img/pic.png" alt="配图"></p>'), BASE))
      .toBe('![配图](https://example.com/posts/img/pic.png)')
  })

  it('无序/有序/嵌套列表', () => {
    const md = convertToMarkdown(
      root('<ul><li>甲</li><li>乙<ul><li>乙一</li></ul></li></ul><ol><li>一</li><li>二</li></ol>'),
      BASE,
    )
    // turndown 实际输出为 "-   甲"（短横线后多空格），断言放宽为正则表达同一语义
    expect(md).toMatch(/-\s+甲/)
    expect(md).toMatch(/-\s+乙/)
    expect(md).toContain('乙一')
    expect(md).toMatch(/1\.\s+一/)
    expect(md).toMatch(/2\.\s+二/)
  })

  it('pre>code 转围栏代码块', () => {
    const md = convertToMarkdown(
      root('<pre><code>const a = 1;\nif (a) { log(a); }</code></pre>'),
      BASE,
    )
    expect(md).toContain('```')
    expect(md).toContain('const a = 1;')
    expect(md).toContain('log(a);')
  })

  it('表格转 GFM', () => {
    const md = convertToMarkdown(
      root('<table><thead><tr><th>名</th><th>值</th></tr></thead><tbody><tr><td>x</td><td>1</td></tr></tbody></table>'),
      BASE,
    )
    expect(md).toMatch(/\|\s*名\s*\|\s*值\s*\|/)
    expect(md).toMatch(/\|\s*x\s*\|\s*1\s*\|/)
  })

  it('引用与分隔线', () => {
    const md = convertToMarkdown(root('<blockquote><p>引用文本</p></blockquote><hr>'), BASE)
    expect(md).toContain('> 引用文本')
    // turndown 的 <hr> 默认输出 "* * *"，与 "---" 同为合法主题分隔线，语义等价
    expect(md).toMatch(/\* \* \*|---/)
  })

  it('剔除 script/style/noscript/iframe', () => {
    expect(convertToMarkdown(
      root('<script>alert(1)</script><style>.a{}</style><p>正文</p><iframe src="https://x"></iframe>'),
      BASE,
    )).toBe('正文')
  })

  it('mailto 等非 http href 原样保留', () => {
    const md = convertToMarkdown(root('<p><a href="mailto:a@b.com">邮件</a></p>'), BASE)
    expect(md).toContain('[邮件](mailto:a@b.com)')
  })

  it('不修改传入的 DOM 节点', () => {
    const node = root('<p><script>bad()</script><a href="/x">链接</a></p>')
    convertToMarkdown(node, BASE)
    expect(node.querySelector('script')).not.toBeNull()
    expect(node.querySelector('a')!.getAttribute('href')).toBe('/x')
  })
})
