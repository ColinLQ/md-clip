import type { Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { FIXTURES, expect, test } from './fixtures'

const ARTICLE = pathToFileURL(path.join(FIXTURES, 'article.html')).href

/**
 * 打开测试文章（扩展有 file:/// 权限，可注入 content script），
 * 再在后台标签页打开 popup 页面充当消息发送方：文章仍是活动标签页，走的就是真实 popup 的路径
 */
async function setup(context: import('@playwright/test').BrowserContext, extBase: string) {
  const article = await context.newPage()
  await article.goto(ARTICLE)
  const popup = await context.newPage()
  await popup.goto(`${extBase}src/popup/index.html`)
  await article.bringToFront()
  return { article, popup }
}

const tabIdOf = (popup: Page, url: string) =>
  popup.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0].id!, url)

test('剪藏到编辑器：新标签页打开带前置信息的正文', async ({ context, extBase }) => {
  const { popup } = await setup(context, extBase)
  const viewerPromise = context.waitForEvent('page', (p) => p.url().includes('/src/viewer/'))
  const res = await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'CLIP_TO_EDITOR' }))
  expect(res).toMatchObject({ ok: true })
  const viewer = await viewerPromise
  await expect(viewer.locator('.preview-pane h1')).toHaveText([/测试文章/]) // 只有一个标题，不重复
  await expect(viewer.locator('.preview-pane table.md-frontmatter')).toContainText('article.html')
  await expect(viewer.locator('.preview-pane pre code')).toContainText('console.log')
  await expect(viewer.locator('.file-name')).toHaveText(/\.md$/)
})

test('复制选中内容为 Markdown：保留行内格式和列表', async ({ context, extBase }) => {
  const { article, popup } = await setup(context, extBase)
  await article.evaluate(() => {
    const range = document.createRange()
    range.setStartBefore(document.getElementById('p1')!)
    range.setEndAfter(document.getElementById('list')!)
    getSelection()!.addRange(range)
  })
  // 右键菜单「复制选中内容为 Markdown」由 background 转发 COPY_SELECTION；
  // 测试里先用选取模式开关触发注入，再直接发同一条指令
  await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'TOGGLE_PICKER' }))
  await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'TOGGLE_PICKER' }))
  const tabId = await tabIdOf(popup, ARTICLE)
  const res = await popup.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'COPY_SELECTION' }), tabId)
  expect(res).toMatchObject({ ok: true })
  await expect(article.locator('#md-clip-toast')).toContainText('已复制')
  const md = await article.evaluate(() => navigator.clipboard.readText())
  expect(md).toContain('**加粗**')
  expect(md).toContain('[一个链接](')
  expect(md).toMatch(/```js\nconst x = 1/)
  expect(md).toMatch(/^[-*]\s+甲项$/m)
})

test('选取模式：↑ 扩大到父元素，Enter 复制', async ({ context, extBase }) => {
  const { article, popup } = await setup(context, extBase)
  const res = await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'TOGGLE_PICKER' }))
  expect(res).toMatchObject({ ok: true, data: { active: true } })
  await article.locator('#sec h2').hover()
  const overlay = article.locator('#md-clip-picker-overlay')
  await expect(overlay).toContainText('h2')
  await article.keyboard.press('ArrowUp')
  await expect(overlay).toContainText('section#sec')
  await article.keyboard.press('ArrowDown')
  await expect(overlay).toContainText('h2')
  await article.keyboard.press('ArrowUp')
  await article.keyboard.press('Enter')
  await expect(overlay).toHaveCount(0)
  await expect(article.locator('#md-clip-toast')).toContainText('已复制')
  const md = await article.evaluate(() => navigator.clipboard.readText())
  expect(md).toContain('## 代码示例')
  expect(md).toContain('乙项')
})

test('安装后注册右键菜单', async ({ sw }) => {
  const ids = ['md-clip-copy-selection', 'md-clip-copy-article', 'md-clip-clip-to-editor']
  await expect
    .poll(() =>
      sw.evaluate(
        (list) => Promise.all(list.map((id) => chrome.contextMenus.update(id, {}).then(() => true, () => false))),
        ids,
      ),
    )
    .toEqual([true, true, true])
})
