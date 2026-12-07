import { describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { extractArticle } from './extractor'

// 正文足够长（Readability 默认 500 字符阈值），噪音足够多
const PAGE = `<!doctype html><html><head><title>示例站</title></head><body>
<nav>首页 分类 关于 订阅</nav>
<article>
  <h1>文章标题在这里</h1>
  <p>${'这是正文第一段的文字，写得足够长以便通过可读性检测。'.repeat(10)}</p>
  <p>这是第二段，继续补充正文字符数量，确保被判定为可读内容。</p>
</article>
<aside>广告 侧边栏 最新评论 热门推荐</aside>
<footer>© 2026 示例站 备案号</footer>
</body></html>`

function doc(html: string): Document {
  // JSDOM 的 url 选项决定 documentURI，Readability 依赖它
  return new JSDOM(html, { url: 'https://example.com/posts/hello' }).window.document
}

describe('extractArticle', () => {
  it('提取正文并剔除导航/侧栏/页脚', () => {
    const article = extractArticle(doc(PAGE))
    expect(article).not.toBeNull()
    const text = article!.content.textContent ?? ''
    expect(text).toContain('文章标题在这里')
    expect(text).toContain('这是正文第一段的文字')
    expect(text).not.toContain('最新评论')
    expect(text).not.toContain('备案号')
  })

  it('不修改传入的 Document（script 标签仍在原文档）', () => {
    const html = PAGE + '<script>var injected = true</script>'
    const d = doc(html)
    extractArticle(d)
    expect(d.querySelector('script')).not.toBeNull()
  })

  it('空 body 返回 null', () => {
    expect(extractArticle(doc('<html><body></body></html>'))).toBeNull()
  })
})
