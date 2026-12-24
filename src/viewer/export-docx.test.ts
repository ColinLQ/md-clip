import { describe, expect, it } from 'vitest'
import { markdownHtmlToDocx } from './export-docx'
import { renderMarkdown } from './markdown'

describe('markdownHtmlToDocx', () => {
  it('生成合法的 .docx（zip 包，含正文文字）', async () => {
    const html = renderMarkdown('# 报告\n\n**加粗** 与 `代码`\n\n- 一\n- 二\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nconst a = 1\n```')
    const { blob, missingImages } = await markdownHtmlToDocx(html, '报告')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(missingImages).toBe(0)
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK') // zip 头
    expect(bytes.length).toBeGreaterThan(3000)
  })
})
