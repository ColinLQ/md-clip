import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { copyFixture, expect, test } from './fixtures'

test.describe('编辑器页面', () => {
  test('欢迎文档：公式、Mermaid、脚注、目录、状态栏', async ({ openViewer }) => {
    const page = await openViewer()
    const preview = page.locator('.preview-pane')
    await expect(preview.locator('.mermaid-block svg')).toBeVisible({ timeout: 15_000 })
    await expect(preview.locator('.katex').first()).toBeVisible()
    await expect(preview.locator('.footnotes li')).toHaveCount(1)
    await expect(page.locator('.cm-content')).toBeVisible() // 默认分栏，加载源码编辑器

    await page.getByRole('button', { name: '目录' }).click()
    await page.getByRole('menuitemradio', { name: /固定展开/ }).click()
    await expect(page.locator('.outline li').first()).toContainText('欢迎使用')
    await expect(page.locator('.status-bar')).toContainText(/\d+ 字/)
  })

  test('目录：收起后悬停展开、点击跳转、刷新后保留方式', async ({ openViewer }) => {
    const page = await openViewer()
    await page.getByRole('button', { name: '目录' }).click()
    await page.getByRole('menuitemradio', { name: /固定展开/ }).click()
    const pane = page.locator('.outline-pane')
    await expect(pane).toBeVisible()

    // 面板上的“收起”按钮 → 只剩左侧细条
    await page.getByRole('button', { name: '收起目录' }).click()
    const rail = page.locator('.outline-rail')
    await expect(rail).toBeVisible()
    await expect(pane).toBeHidden()

    // 鼠标移上去浮出，移开后收回
    await rail.hover()
    await expect(pane).toBeVisible()
    await pane.locator('li').first().getByRole('button').click()
    await page.mouse.move(900, 400)
    await expect(pane).toBeHidden()

    // 刷新后仍是收起状态；快捷键切回固定
    await page.reload()
    await expect(page.locator('.outline-rail')).toBeVisible()
    await page.keyboard.press('ControlOrMeta+\\')
    await expect(page.locator('.outline-rail')).toHaveCount(0)
    await expect(pane).toBeVisible()

    await page.getByRole('button', { name: '隐藏目录' }).click()
    await expect(page.locator('.outline-dock')).toHaveCount(0)
  })

  test('打开本地文件：前置信息、相对图片、预览模式不加载编辑器', async ({ openViewer, tmpDir }) => {
    copyFixture('pixel.png', tmpDir)
    const file = copyFixture('sample.md', tmpDir)
    await openViewer() // 先清掉视图模式偏好
    const page = await openViewer(`?src=${encodeURIComponent(pathToFileURL(file).href)}`)
    const body = page.locator('.preview-pane .markdown-body')
    await expect(body.locator('h1')).toHaveText('示例文档')
    await expect(body.locator('table.md-frontmatter')).toContainText('e2e')
    await expect(body.locator('img')).toHaveAttribute('src', pathToFileURL(`${tmpDir}/pixel.png`).href)
    await expect(body.locator('.hljs-keyword').first()).toHaveText('const')
    await expect(page.locator('.file-name')).toHaveText('sample.md')
    await expect(page.getByRole('radio', { name: '预览' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('.cm-editor')).toHaveCount(0)
  })

  test('编辑：实时预览、未保存标记、刷新后保留修改', async ({ openViewer }) => {
    const page = await openViewer()
    await page.getByRole('radio', { name: '分栏' }).click()
    await page.locator('.cm-content').click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('# 新标题\n\n内容')
    await expect(page.locator('.preview-pane h1')).toHaveText('新标题')
    await expect(page.locator('.dirty')).toBeVisible()

    await page.reload()
    await expect(page.locator('.preview-pane h1')).toHaveText('新标题')
    await expect(page.locator('.dirty')).toBeVisible()
  })

  test('外部修改：没有未保存修改时自动载入', async ({ openViewer, tmpDir }) => {
    const file = copyFixture('sample.md', tmpDir)
    const page = await openViewer(`?src=${encodeURIComponent(pathToFileURL(file).href)}`)
    await expect(page.locator('.preview-pane h1')).toHaveText('示例文档')
    fs.writeFileSync(file, '# 外部改过了\n')
    await expect(page.locator('.preview-pane h1')).toHaveText('外部改过了', { timeout: 8_000 })
    await expect(page.locator('.toast')).toContainText('外部修改')
  })

  test('剪藏：带前置信息打开为未保存文档', async ({ sw, openViewer }) => {
    await sw.evaluate(() =>
      chrome.storage.session.set({
        'clip-doc:t1': { markdown: '正文内容', title: '剪藏标题', url: 'https://example.com/post', clippedAt: '2026-12-25 10:00' },
      }),
    )
    const page = await openViewer('?clip=t1')
    await expect(page.locator('.preview-pane h1')).toHaveText('剪藏标题')
    await expect(page.locator('.preview-pane table.md-frontmatter')).toContainText('https://example.com/post')
    await expect(page.locator('.file-name')).toHaveText('剪藏标题.md')
    await expect(page.locator('.dirty')).toBeVisible()
    expect(new URL(page.url()).search).toBe('') // 一次性参数用完即清
    expect(await sw.evaluate(() => chrome.storage.session.get('clip-doc:t1'))).toEqual({}) // 暂存已删除
  })

  test('窄窗口工具栏不溢出', async ({ openViewer }) => {
    const page = await openViewer()
    for (const width of [1000, 820]) {
      await page.setViewportSize({ width, height: 500 })
      const overflow = await page.locator('.toolbar').evaluate((el) => el.scrollWidth - el.clientWidth)
      expect(overflow, `宽 ${width}px`).toBeLessThanOrEqual(0)
    }
  })
})

test.describe('导出', () => {
  test('复制到公众号：行内样式富文本', async ({ openViewer }) => {
    const page = await openViewer()
    await page.getByRole('button', { name: '导出' }).click()
    await page.getByRole('menuitem', { name: /复制到公众号/ }).click()
    await expect(page.locator('.toast')).toContainText('已复制', { timeout: 20_000 })
    const items = await page.evaluate(() => (window as unknown as { __clipboard: { type: string; text?: string }[] }).__clipboard)
    const html = items.find((i) => i.type === 'text/html')?.text ?? ''
    expect(html).toContain('欢迎使用')
    expect(html).toMatch(/<h1[^>]+style="[^"]*font-size/)
    expect(html).not.toContain('<style')
    expect(items.find((i) => i.type === 'text/plain')?.text).toContain('欢迎使用')
  })

  for (const [label, name, check] of [
    ['导出 HTML', '未命名.html', (s: Saved) => expect(s.text).toMatch(/<style>[\s\S]*<h1[^>]*>欢迎使用/)],
    ['导出 Word', '未命名.docx', (s: Saved) => expect(s.zip).toBe(true)],
    ['保存为 PNG', '未命名.png', (s: Saved) => expect(s.size).toBeGreaterThan(10_000)],
  ] as const) {
    test(label, async ({ openViewer }) => {
      const page = await openViewer()
      await expect(page.locator('.preview-pane .mermaid-block svg')).toBeVisible({ timeout: 15_000 })
      await page.getByRole('button', { name: '导出' }).click()
      await page.getByRole('menuitem', { name: new RegExp(label) }).click()
      await expect(page.locator('.toast')).toBeVisible({ timeout: 30_000 })
      const saved = await page.evaluate(() => (window as unknown as { __saved: Saved[] }).__saved)
      expect(saved.map((s) => s.name)).toEqual([name])
      check(saved[0])
    })
  }
})

type Saved = { name: string; size: number; zip: boolean; text?: string }
