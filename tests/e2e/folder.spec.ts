import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

/**
 * 文件夹相关功能需要真实的目录句柄：用浏览器的私有文件系统（OPFS）模拟用户的文件夹，
 * 文件选择框 / 文件夹选择框换成直接返回其中的句柄
 */
async function openDocInOpfs(page: Page, markdown: string): Promise<void> {
  await page.evaluate(async (md) => {
    const root = await navigator.storage.getDirectory()
    const docs = await root.getDirectoryHandle('docs', { create: true })
    const file = await docs.getFileHandle('note.md', { create: true })
    const w = await file.createWritable()
    await w.write(md)
    await w.close()
    const assets = await docs.getDirectoryHandle('assets', { create: true })
    const png = await assets.getFileHandle('pic.png', { create: true })
    const pw = await png.createWritable()
    await pw.write(Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0)))
    await pw.close()
    const win = window as unknown as Record<string, unknown>
    win.showOpenFilePicker = async () => [file]
    win.showDirectoryPicker = async () => docs
  }, markdown)
  await page.getByRole('button', { name: '文件' }).click()
  await page.getByRole('menuitem', { name: /打开/ }).click()
  await expect(page.locator('.file-name')).toHaveText('note.md')
}

test('相对图片：授权文件夹后显示', async ({ openViewer }) => {
  const page = await openViewer()
  await openDocInOpfs(page, '# 笔记\n\n![](assets/pic.png)\n')
  const banner = page.locator('.folder-banner')
  await expect(banner).toBeVisible()
  await banner.getByRole('button', { name: '授权文件夹' }).click()
  await expect(banner).toHaveCount(0)
  await expect(page.locator('.preview-pane img')).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => page.locator('.preview-pane img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1)
  await expect(page.locator('.status-bar')).toContainText('docs')

  // 再次打开同一文件夹里的文档：已授权，直接显示
  await page.reload()
  await expect(page.locator('.preview-pane img')).toHaveAttribute('src', /^blob:/)
  await expect(page.locator('.folder-banner')).toHaveCount(0)
})

test('粘贴图片：存到 assets/ 并插入链接', async ({ openViewer }) => {
  const page = await openViewer()
  await openDocInOpfs(page, '# 笔记\n\n')
  await page.getByRole('radio', { name: '分栏' }).click()
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  // 构造一个带 PNG 的粘贴事件
  await page.locator('.cm-content').evaluate(async (el) => {
    const blob = await (await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==')).blob()
    const data = new DataTransfer()
    data.items.add(new File([blob], 'image.png', { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('.toast')).toContainText('图片已保存到 assets/')
  await expect(page.locator('.cm-content')).toContainText(/!\[\]\(assets\/note-\d{8}-\d{6}\.png\)/)
  const saved = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const assets = await (await root.getDirectoryHandle('docs')).getDirectoryHandle('assets')
    const names: string[] = []
    for await (const name of (assets as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name)
    return names
  })
  expect(saved.some((n) => /^note-\d{8}-\d{6}\.png$/.test(n))).toBe(true)
  await expect(page.locator('.preview-pane img')).toHaveAttribute('src', /^blob:/)
})

test('未保存的新文档粘贴图片：提示先保存', async ({ openViewer }) => {
  const page = await openViewer()
  await page.locator('.cm-content').click()
  await page.locator('.cm-content').evaluate((el) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(8)], 'x.png', { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('.toast.error')).toContainText('请先保存文档')
})
