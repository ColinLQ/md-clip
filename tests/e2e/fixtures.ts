import { test as base, chromium } from '@playwright/test'
import type { BrowserContext, Page, Worker } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const DIST = path.resolve(import.meta.dirname, '../../dist')

/**
 * 测试用的扩展副本：content script 模块在正式构建里只对 http(s) 页面可访问，
 * 测试页是本地 file:// 文件，所以在副本的 manifest 里放开 file:///*（不改动 dist 本身）
 */
function prepareExtension(): string {
  if (!fs.existsSync(path.join(DIST, 'manifest.json'))) throw new Error('请先运行 pnpm build')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-clip-ext-'))
  fs.cpSync(DIST, dir, { recursive: true })
  const manifestPath = path.join(dir, 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  for (const entry of manifest.web_accessible_resources ?? []) entry.matches.push('file:///*')
  fs.writeFileSync(manifestPath, JSON.stringify(manifest))
  return dir
}
export const FIXTURES = path.resolve(import.meta.dirname, 'fixtures')

type Fixtures = {
  context: BrowserContext
  sw: Worker
  /** 扩展页面根地址 chrome-extension://<id>/ */
  extBase: string
  /** 打开编辑器页面（可带查询参数），等首屏渲染完成 */
  openViewer: (query?: string) => Promise<Page>
  /** 临时目录（每个测试独立），用来放会被改动的 .md 文件 */
  tmpDir: string
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const extension = prepareExtension()
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium', // 新版无头模式，支持加载扩展
      viewport: { width: 1280, height: 820 },
      permissions: ['clipboard-read', 'clipboard-write'],
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    })
    await use(context)
    await context.close()
    fs.rmSync(extension, { recursive: true, force: true })
  },
  sw: async ({ context }, use) => {
    await use(context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')))
  },
  extBase: async ({ sw }, use) => {
    await use(new URL('/', sw.url()).href)
  },
  openViewer: async ({ context, extBase }, use) => {
    await use(async (query = '') => {
      const page = await context.newPage()
      page.on('pageerror', (err) => console.error('[pageerror]', err.message))
      await stubFilePickers(page)
      await page.goto(`${extBase}src/viewer/index.html${query}`)
      await page.locator('.preview-pane .markdown-body > *').first().waitFor()
      return page
    })
  },
  // eslint-disable-next-line no-empty-pattern
  tmpDir: async ({}, use) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-clip-e2e-'))
    await use(dir)
    fs.rmSync(dir, { recursive: true, force: true })
  },
})
export { expect } from '@playwright/test'

/**
 * 无头测试里没法操作系统保存框：showSaveFilePicker 换成内存句柄，
 * 写入内容放到 window.__saved（{name, type, size, text?}）；剪贴板写入记录到 window.__clipboard
 */
async function stubFilePickers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    w.__saved = []
    w.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => ({
      kind: 'file',
      name: suggestedName,
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      getFile: async () => new File([], suggestedName),
      isSameEntry: async () => false,
      createWritable: async () => {
        const parts: BlobPart[] = []
        return {
          write: async (c: BlobPart) => void parts.push(c),
          close: async () => {
            const blob = new Blob(parts)
            const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
            ;(w.__saved as unknown[]).push({
              name: suggestedName,
              size: blob.size,
              zip: head[0] === 0x50 && head[1] === 0x4b,
              text: /\.(md|html)$/.test(suggestedName) ? await blob.text() : undefined,
            })
          },
        }
      },
    })
    w.__clipboard = []
    navigator.clipboard.write = async (items: ClipboardItem[]) => {
      for (const item of items)
        for (const type of item.types) {
          const blob = await item.getType(type)
          ;(w.__clipboard as unknown[]).push({ type, size: blob.size, text: type.startsWith('text/') ? await blob.text() : undefined })
        }
    }
  })
}

export function copyFixture(name: string, dir: string): string {
  const target = path.join(dir, name)
  fs.copyFileSync(path.join(FIXTURES, name), target)
  return target
}
