<script setup lang="ts">
// Markdown 编辑器页面：打开本地文件渲染、分栏在线编辑、保存回原文件，
// 导出 PDF / Word / 图片 / HTML、复制到公众号；目录、字数统计、外部修改检测、最近文件。
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { clipDocKey, clipFileName, clipToMarkdown, localDocKey } from '../shared/messages'
import type { ClipDoc } from '../shared/messages'
import AccentMenu from './components/AccentMenu.vue'
import DropdownMenu from './components/DropdownMenu.vue'
import OutlinePane from './components/OutlinePane.vue'
import type { OutlineItem, OutlineMode } from './components/OutlinePane.vue'
import ThemeMenu from './components/ThemeMenu.vue'
import { fileNameFromUrl, isAbort, pickMarkdownFile, readFileUrl, replaceExt, saveAs, writeToHandle } from './file-io'
import { authorizeDocFolder, findDocFolder, readRelativeFile, savePastedImage } from './folders'
import type { DocFolder } from './folders'
import { ensurePermission } from './idb'
import { countWords, hasPending, isRelativeUrl, loadAssets, newPending, renderMarkdown, renderMarkdownComplete } from './markdown'
import { addRecent, clearRecent, listRecent, removeRecent } from './recent'
import type { RecentFile } from './recent'
import { createScrollLock, lineForPreviewTop, previewTopForLine } from './scroll-sync'
import { loadHandle, loadSnapshot, readIfPermitted, saveHandle, saveSnapshot } from './session'
import { THEMES, loadAccents, loadTheme, saveAccents, saveTheme } from './themes'
import type { ThemeId } from './themes'

type Mode = 'preview' | 'split' | 'edit'
const MODES: { value: Mode; label: string }[] = [
  { value: 'preview', label: '预览' },
  { value: 'split', label: '分栏' },
  { value: 'edit', label: '编辑' },
]
const DOCX_TYPES: MdFilePickerType[] = [
  {
    description: 'Word 文档',
    accept: { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] },
  },
]
const PNG_TYPES: MdFilePickerType[] = [{ description: 'PNG 图片', accept: { 'image/png': ['.png'] } }]
const HTML_TYPES: MdFilePickerType[] = [{ description: '网页', accept: { 'text/html': ['.html'] } }]

const WELCOME = `# 欢迎使用 md-clip Markdown 编辑器

- 点击 **文件 › 打开**，或把 \`.md\` 文件拖进窗口；在浏览器里打开本地 \`file:///…/xxx.md\` 也会自动渲染
- 左侧编辑、右侧实时预览，两边滚动同步；\`Ctrl/⌘ + S\` 保存回原文件
- **导出** 菜单：复制到公众号、复制图片、PDF、Word、HTML

> [!TIP]
> 支持 GitHub 提示块、脚注[^1]、数学公式 $E = mc^2$ 和 Mermaid 图表。

\`\`\`mermaid
graph LR
  剪藏网页 --> 编辑 --> 导出
\`\`\`

| 功能 | 快捷键 |
| --- | --- |
| 保存 / 另存为 | Ctrl/⌘ + S / Shift + S |
| 打开 | Ctrl/⌘ + O |
| 查找 / 替换 | Ctrl/⌘ + F / Alt + F |
| 加粗 / 斜体 | Ctrl/⌘ + B / I |

[^1]: 脚注会排在文末。
`

// ---------- 文档状态 ----------
const text = ref('')
const savedText = ref('')
const fileName = ref('未命名.md')
const sourceUrl = ref('') // file:// 来源，用于补全相对图片路径
const handle = shallowRef<FileSystemFileHandle | null>(null)
const dirty = computed(() => text.value !== savedText.value)

const MODE_KEY = 'md-clip:view-mode'
const storedMode = localStorage.getItem(MODE_KEY)
/** 用户选过的视图模式（刷新、重新打开都沿用）；没选过时按场景给默认值 */
const preferredMode = MODES.some((m) => m.value === storedMode) ? (storedMode as Mode) : null
// 打开本地文件默认只看预览（也就不必加载源码编辑器），其余默认分栏
const mode = ref<Mode>(preferredMode ?? (new URLSearchParams(location.search).has('src') ? 'preview' : 'split'))
watch(mode, (m) => localStorage.setItem(MODE_KEY, m))

// ---------- 目录：固定展开 / 收起（悬停展开） / 隐藏 ----------
const OUTLINE_KEY = 'md-clip:outline'
const OUTLINE_MODES: { value: OutlineMode; label: string; desc: string }[] = [
  { value: 'pinned', label: '固定展开', desc: '目录常驻左侧，占一栏' },
  { value: 'peek', label: '收起，悬停展开', desc: '平时只留一条细边，鼠标移上去浮出目录' },
  { value: 'off', label: '隐藏', desc: '' },
]
function loadOutlineMode(): OutlineMode {
  const v = localStorage.getItem(OUTLINE_KEY)
  if (v === '1') return 'pinned' // 旧版本只有开 / 关
  return OUTLINE_MODES.some((m) => m.value === v) ? (v as OutlineMode) : 'off'
}
const outlineMode = ref<OutlineMode>(loadOutlineMode())
watch(outlineMode, (v) => {
  localStorage.setItem(OUTLINE_KEY, v)
  peekOpen.value = false
})
const outlineMenu = ref<InstanceType<typeof DropdownMenu>>()
function setOutlineMode(v: OutlineMode): void {
  outlineMode.value = v
  outlineMenu.value?.close()
}

// 收起状态下的浮出：鼠标进入稍等再展开（免得划过边缘就弹出），离开稍等再收（免得手抖就关）
const peekOpen = ref(false)
const outlineDock = ref<HTMLElement>()
let peekTimer = 0
function schedulePeek(open: boolean, delay: number): void {
  window.clearTimeout(peekTimer)
  peekTimer = window.setTimeout(() => (peekOpen.value = open), delay)
}
function onDockEnter(e: PointerEvent): void {
  if (outlineMode.value === 'peek' && e.pointerType === 'mouse') schedulePeek(true, 120)
}
function onDockLeave(e: PointerEvent): void {
  if (outlineMode.value === 'peek' && e.pointerType === 'mouse') schedulePeek(false, 300)
}
// 键盘 Tab 进来时展开；鼠标点细条的那次聚焦不算，交给点击处理
function onDockFocusIn(e: FocusEvent): void {
  if (outlineMode.value === 'peek' && (e.target as Element).matches(':focus-visible')) peekOpen.value = true
}
function onDockFocusOut(e: FocusEvent): void {
  if (!outlineDock.value?.contains(e.relatedTarget as Node | null)) schedulePeek(false, 0)
}
/** Ctrl/⌘+\：目录在“固定展开”和“收起”之间切换；隐藏时直接固定展开 */
function toggleOutlinePin(): void {
  outlineMode.value = outlineMode.value === 'pinned' ? 'peek' : 'pinned'
}

// ---------- 主题 ----------
const theme = ref<ThemeId>(loadTheme())
const themeInfo = computed(() => THEMES.find((t) => t.id === theme.value) ?? THEMES[0])
watch(theme, saveTheme)

// 主题色：只有声明了色板的主题可调，每个主题各记各的
const accents = ref(loadAccents())
const accent = computed(() => accents.value[theme.value] ?? themeInfo.value.accents?.[0] ?? '')
const accentCustomized = computed(() => !!accents.value[theme.value])
/** 预览区行内样式：覆盖主题 CSS 里的 --md-accent，其余颜色由它推导 */
const previewStyle = computed<Record<string, string> | undefined>(() => {
  const custom = accents.value[theme.value]
  return themeInfo.value.accents && custom ? { '--md-accent': custom } : undefined
})
function setAccent(color: string | null): void {
  const next = { ...accents.value }
  if (!color || color.toLowerCase() === themeInfo.value.accents?.[0]) delete next[theme.value]
  else next[theme.value] = color.toLowerCase()
  accents.value = next
  saveAccents(next)
}

// ---------- 界面状态 ----------
const html = ref('')
const busy = ref(false)
const dragging = ref(false)
const toast = ref<{ text: string; error: boolean } | null>(null)
const cursor = ref({ line: 1, col: 1 })
const words = computed(() => countWords(text.value))
const outline = ref<OutlineItem[]>([])
const activeHeading = ref(-1)
const recent = ref<RecentFile[]>([])
/** 文件在外部被修改、而本地也有未保存修改时，暂存外部版本等用户选择 */
const externalText = ref<string | null>(null)

// 源码编辑器（CodeMirror，体积较大）：第一次显示编辑区时才加载；
// 打开本地 .md 默认是预览模式，用不到编辑器就不加载
const MdEditor = defineAsyncComponent(() => import('./components/MdEditor.vue'))
type EditorApi = { focus(): void; scrollToLine(line: number): void; revealLine(line: number): void }
const editor = ref<EditorApi>()
const editorWanted = ref(false)
watch(mode, (m) => m !== 'preview' && (editorWanted.value = true), { immediate: true })
const previewPaneEl = ref<HTMLElement>()
const fileMenu = ref<InstanceType<typeof DropdownMenu>>()
const exportMenu = ref<InstanceType<typeof DropdownMenu>>()

// ---------- 提示 ----------
let toastTimer: number | undefined
function notify(message: string, error = false): void {
  toast.value = { text: message, error }
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = null), error ? 4500 : 2400)
}
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// ---------- 文档所在文件夹（相对图片、粘贴图片） ----------
const docFolder = shallowRef<DocFolder | null>(null)
/** 相对图片 → blob: 地址（通过授权的文件夹读取） */
const folderImages = new Map<string, string>()
const missingImages = new Set<string>()
/** 文档有相对路径图片，但拿不到它所在的位置（选择框打开的文件，未授权文件夹） */
const needFolder = ref(false)
const docRef = () => ({ name: fileName.value, handle: handle.value, url: sourceUrl.value || undefined })

function resetFolder(): void {
  docFolder.value = null
  for (const url of folderImages.values()) URL.revokeObjectURL(url)
  folderImages.clear()
}

async function loadFolderImages(): Promise<void> {
  const folder = docFolder.value
  if (!folder || !missingImages.size) return
  const wanted = [...missingImages]
  missingImages.clear()
  let changed = false
  await Promise.all(
    wanted.map(async (src) => {
      const file = await readRelativeFile(folder, src)
      if (file && docFolder.value === folder) {
        folderImages.set(src, URL.createObjectURL(file))
        changed = true
      }
    }),
  )
  if (changed) render()
}

async function authorizeFolder(): Promise<boolean> {
  try {
    const folder = await authorizeDocFolder(docRef())
    if (!folder) return false
    resetFolder()
    docFolder.value = folder
    render()
    notify(`已授权文件夹「${folder.dir.name}」`)
    return true
  } catch (err) {
    notify(errorText(err), true)
    return false
  }
}

/** 粘贴图片：存到文档旁的 assets/ 并插入链接 */
async function onPasteImage(file: File, insert: (md: string) => void): Promise<void> {
  if (!handle.value && !sourceUrl.value) {
    notify('请先保存文档，粘贴的图片会存到文档旁边的 assets 文件夹', true)
    return
  }
  try {
    const folder = docFolder.value ?? (await findDocFolder(docRef()))
    if (!folder) {
      notify('请选择文档所在的文件夹，图片会保存到其中的 assets 文件夹')
      if (!(await authorizeFolder())) return
    } else docFolder.value = folder
    const rel = await savePastedImage(docFolder.value!, file, fileName.value)
    insert(`![](${rel})`)
    notify(`图片已保存到 ${rel}`)
  } catch (err) {
    notify(`保存图片失败：${errorText(err)}`, true)
  }
}

// ---------- 渲染（输入防抖；代码语言 / 公式 / 图表按需加载后再渲染一次） ----------
let renderTimer: number | undefined
function renderOptions() {
  return {
    baseUrl: sourceUrl.value || undefined,
    dark: !!themeInfo.value.dark,
    resolveImage: docFolder.value
      ? (src: string) => {
          const url = folderImages.get(src)
          if (!url) missingImages.add(src)
          return url
        }
      : undefined,
  }
}
function render(): void {
  window.clearTimeout(renderTimer)
  const pending = newPending(!!themeInfo.value.dark)
  html.value = renderMarkdown(text.value, renderOptions(), pending)
  needFolder.value = !!handle.value && !sourceUrl.value && !docFolder.value && /<img [^>]*data-src=/.test(html.value)
  if (hasPending(pending)) void loadAssets(pending).then((ok) => ok && render())
  if (missingImages.size) void loadFolderImages()
}
watch(text, () => {
  window.clearTimeout(renderTimer)
  renderTimer = window.setTimeout(render, 80)
})
watch(() => themeInfo.value.dark, render) // Mermaid 深浅配色不同
watch([fileName, dirty], () => {
  document.title = `${dirty.value ? '● ' : ''}${fileName.value} · md-clip`
})

/** 导出用：等代码高亮、公式、图表都加载完的渲染结果 */
const completeHtml = (): Promise<string> => renderMarkdownComplete(text.value, renderOptions())

// ---------- 目录与当前章节 ----------
watch(html, async () => {
  await nextTick()
  const article = previewPaneEl.value?.querySelector('.markdown-body')
  if (!article) return
  outline.value = [...article.querySelectorAll<HTMLElement>('h1, h2, h3, h4')]
    .filter((h) => !h.closest('.footnotes'))
    .map((h, index) => ({ level: Number(h.tagName[1]), text: h.textContent?.trim() ?? '', line: lineOf(h), index }))
  updateActiveHeading()
})
/** 标题所在源码行：标题自身或所在顶层块的 data-line */
function lineOf(el: HTMLElement): number {
  return Number(el.closest<HTMLElement>('[data-line]')?.dataset.line ?? 0)
}
function headingEls(): HTMLElement[] {
  return [...(previewPaneEl.value?.querySelectorAll<HTMLElement>('.markdown-body :is(h1, h2, h3, h4)') ?? [])].filter(
    (h) => !h.closest('.footnotes'),
  )
}
let editorTopLine = 0
function updateActiveHeading(): void {
  const pane = previewPaneEl.value
  if (mode.value === 'edit' || !pane) {
    // 只显示编辑区时按编辑区顶部所在行判断
    let idx = -1
    for (const item of outline.value) if (item.line <= editorTopLine + 0.5) idx = item.index
    activeHeading.value = idx
    return
  }
  const top = pane.getBoundingClientRect().top + 24
  let idx = -1
  headingEls().forEach((h, i) => {
    if (h.getBoundingClientRect().top <= top) idx = i
  })
  activeHeading.value = idx
}
function jumpTo(item: OutlineItem): void {
  const pane = previewPaneEl.value
  const el = headingEls()[item.index]
  if (mode.value !== 'edit' && pane && el) {
    scrollLock.lock('preview')
    pane.scrollTo({ top: el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 12 })
  }
  if (mode.value !== 'preview') {
    scrollLock.lock('editor')
    editor.value?.revealLine(item.line)
  }
  activeHeading.value = item.index
}

// ---------- 滚动同步（分栏时按源码行对齐，双向） ----------
const scrollLock = createScrollLock()
function onEditorScroll(line: number): void {
  editorTopLine = line
  if (mode.value === 'edit') updateActiveHeading()
  const pane = previewPaneEl.value
  if (mode.value !== 'split' || !pane || scrollLock.locked('editor')) return
  scrollLock.lock('preview')
  pane.scrollTop = previewTopForLine(pane, line)
}
function onPreviewScroll(): void {
  updateActiveHeading()
  const pane = previewPaneEl.value
  if (mode.value !== 'split' || !pane || scrollLock.locked('preview')) return
  scrollLock.lock('editor')
  editor.value?.scrollToLine(lineForPreviewTop(pane, pane.scrollTop))
}

// ---------- 载入文档 ----------
let lastModified = 0
function setDocument(doc: {
  text: string
  name: string
  handle?: FileSystemFileHandle | null
  url?: string
  /** 新建、剪藏等尚未保存过的内容 */
  unsaved?: boolean
}): void {
  const changedFile = doc.handle !== handle.value || (doc.url ?? '') !== sourceUrl.value || doc.name !== fileName.value
  text.value = doc.text
  savedText.value = doc.unsaved ? '' : doc.text
  fileName.value = doc.name
  handle.value = doc.handle ?? null
  sourceUrl.value = doc.url ?? ''
  externalText.value = null
  lastModified = 0
  // 地址栏只保留 ?src=（刷新时据此恢复 file:// 文档），其余参数一次性用完即清
  history.replaceState(null, '', doc.url ? `${location.pathname}?src=${encodeURIComponent(doc.url)}` : location.pathname)
  if (changedFile) {
    resetFolder()
    void findDocFolder(docRef()).then((folder) => {
      if (folder && !docFolder.value) {
        docFolder.value = folder
        render()
      }
    })
    if (doc.handle || doc.url) void addRecent({ name: doc.name, handle: doc.handle ?? undefined, url: doc.url }).then((l) => (recent.value = l))
  }
  render()
}

// ---------- 刷新后恢复 ----------
let persistTimer: number | undefined
function persist(): void {
  window.clearTimeout(persistTimer)
  saveSnapshot({
    name: fileName.value,
    text: text.value,
    savedText: savedText.value,
    url: sourceUrl.value || undefined,
    hasHandle: !!handle.value,
  })
}
watch([text, savedText, fileName, sourceUrl, handle], () => {
  window.clearTimeout(persistTimer)
  persistTimer = window.setTimeout(persist, 300)
})
watch(handle, (h) => void saveHandle(h).catch(() => undefined))

/** 恢复本标签页刷新前的文档；没有未保存修改时尽量读取文件最新内容 */
async function restoreSession(): Promise<boolean> {
  const params = new URLSearchParams(location.search)
  if (params.has('clip')) return false // 新的剪藏
  const snap = loadSnapshot()
  if (!snap) return false
  const src = params.get('src')
  if (src && snap.url !== src) return false // 地址已换成别的文件
  const h = snap.hasHandle ? await loadHandle().catch(() => null) : null
  if (snap.text === snap.savedText) {
    const fresh = h ? await readIfPermitted(h) : snap.url ? await readFileUrl(snap.url).catch(() => null) : null
    if (fresh != null) {
      setDocument({ text: fresh, name: snap.name, handle: h, url: snap.url })
      return true
    }
  }
  setDocument({ text: snap.savedText, name: snap.name, handle: h, url: snap.url })
  text.value = snap.text // 保留未保存的修改
  return true
}

function confirmDiscard(): boolean {
  return !dirty.value || window.confirm('当前修改尚未保存，确定要放弃并打开其他文件吗？')
}

/** 地址里的 ?src=（本地文件）或 ?clip=（网页剪藏）。暂存在 storage.session 的内容读完即删 */
async function loadFromUrlParams(): Promise<boolean> {
  const params = new URLSearchParams(location.search)
  const clip = params.get('clip')
  if (clip) {
    const key = clipDocKey(clip)
    const doc = (await chrome.storage.session.get(key))[key] as ClipDoc | undefined
    void chrome.storage.session.remove(key)
    if (!doc) {
      notify('剪藏内容已失效，请重新剪藏', true)
      return false
    }
    setDocument({ text: clipToMarkdown(doc), name: clipFileName(doc.title), unsaved: true })
    if (!preferredMode) mode.value = 'split'
    return true
  }
  const src = params.get('src')
  if (!src) return false
  const id = params.get('doc')
  const key = id ? localDocKey(id) : null
  let content: string | undefined
  try {
    content = await readFileUrl(src) // 按 UTF-8 重新读，避免页面编码识别错误
  } catch {
    if (key) content = ((await chrome.storage.session.get(key))[key] as { text?: string } | undefined)?.text
  }
  if (key) void chrome.storage.session.remove(key)
  if (content == null) {
    notify('无法读取该文件：请在扩展详情页开启「允许访问文件网址」', true)
    return false
  }
  setDocument({ text: content, name: fileNameFromUrl(src), url: src })
  if (!preferredMode) mode.value = 'preview'
  return true
}

function newDocument(): void {
  fileMenu.value?.close()
  if (!confirmDiscard()) return
  setDocument({ text: '', name: '未命名.md' })
  if (mode.value === 'preview') mode.value = 'split'
  void nextTick(() => editor.value?.focus())
}

async function openFile(): Promise<void> {
  fileMenu.value?.close()
  if (!confirmDiscard()) return
  try {
    const picked = await pickMarkdownFile()
    if (picked) setDocument({ text: await picked.file.text(), name: picked.file.name, handle: picked.handle })
  } catch (err) {
    notify(`打开失败：${errorText(err)}`, true)
  }
}

async function openRecent(r: RecentFile): Promise<void> {
  fileMenu.value?.close()
  if (!confirmDiscard()) return
  try {
    if (r.handle) {
      if (!(await ensurePermission(r.handle, 'read', true))) return notify('没有读取该文件的权限', true)
      const f = await r.handle.getFile()
      setDocument({ text: await f.text(), name: f.name, handle: r.handle })
    } else if (r.url) {
      setDocument({ text: await readFileUrl(r.url), name: fileNameFromUrl(r.url), url: r.url })
    }
  } catch {
    notify(`「${r.name}」已移动或删除，已从最近文件中移除`, true)
    recent.value = await removeRecent(r)
  }
}

async function clearRecentFiles(): Promise<void> {
  fileMenu.value?.close()
  await clearRecent()
  recent.value = []
}

// ---------- 保存 ----------
async function save(): Promise<void> {
  if (!handle.value) return saveFileAs()
  try {
    const content = text.value
    await writeToHandle(handle.value, content)
    savedText.value = content
    externalText.value = null
    notify(`已保存 ${fileName.value}`)
  } catch (err) {
    if (!isAbort(err)) notify(`保存失败：${errorText(err)}`, true)
  }
}

async function saveFileAs(): Promise<void> {
  fileMenu.value?.close()
  try {
    const content = text.value
    const newHandle = await saveAs(content, fileName.value)
    if (!newHandle) return
    setDocument({ text: content, name: newHandle.name, handle: newHandle })
    notify(`已保存 ${newHandle.name}`)
  } catch (err) {
    notify(`保存失败：${errorText(err)}`, true)
  }
}

// ---------- 外部修改检测（每 2 秒，页面可见时） ----------
let watching = false
async function checkExternalChange(): Promise<void> {
  if (watching || document.visibilityState !== 'visible' || externalText.value != null) return
  watching = true
  try {
    let current: string | null = null
    if (handle.value) {
      if (!(await ensurePermission(handle.value, 'read'))) return
      const f = await handle.value.getFile()
      if (f.lastModified === lastModified) return
      lastModified = f.lastModified
      current = await f.text()
    } else if (sourceUrl.value) {
      current = await readFileUrl(sourceUrl.value).catch(() => null)
    }
    if (current == null || current === savedText.value) return
    if (!dirty.value) {
      text.value = current
      savedText.value = current
      notify('文件已在外部修改，已载入最新内容')
    } else {
      externalText.value = current
    }
  } catch {
    // 文件被删除、权限被收回等：不打扰
  } finally {
    watching = false
  }
}
function loadExternal(): void {
  if (externalText.value == null) return
  text.value = externalText.value
  savedText.value = externalText.value
  externalText.value = null
}
function keepMine(): void {
  // 以外部版本为「已保存」基准，继续编辑；保存时覆盖外部修改
  if (externalText.value != null) savedText.value = externalText.value
  externalText.value = null
}

// ---------- 导出 ----------
const stageSource = (htmlSrc: string | Promise<string>) => ({ html: htmlSrc, theme: theme.value, style: previewStyle.value })
const baseName = () => replaceExt(fileName.value, '')

async function runExport(task: () => Promise<void>): Promise<void> {
  exportMenu.value?.close()
  if (busy.value) return
  busy.value = true
  try {
    await task()
  } finally {
    busy.value = false
  }
}

function exportPdf(): void {
  exportMenu.value?.close()
  render() // 确保预览是最新内容（打印样式只输出预览区）
  const prevTitle = document.title
  document.title = baseName() // 作为 PDF 默认文件名
  window.print()
  document.title = prevTitle
}

const exportWord = () =>
  runExport(async () => {
    try {
      const [{ markdownHtmlToDocx }, { readPalette }] = await Promise.all([import('./export-docx'), import('./theme-palette')])
      // 深色主题的颜色放进白底 Word 不好读，用默认浅色
      const palette = !themeInfo.value.dark && previewPaneEl.value ? readPalette(previewPaneEl.value) : undefined
      let missing = 0
      const blob = completeHtml().then(async (h) => {
        const r = await markdownHtmlToDocx(h, baseName(), palette)
        missing = r.missingImages
        return r.blob
      })
      const saved = await saveAs(blob, `${baseName()}.docx`, DOCX_TYPES)
      if (saved || !('showSaveFilePicker' in window)) notify(missing ? `已导出 Word，${missing} 张图片无法读取未嵌入` : '已导出 Word')
    } catch (err) {
      notify(`导出 Word 失败：${errorText(err)}`, true)
    }
  })

/** 按当前主题、主题色生成长图（截图库按需加载） */
async function makeImage(): Promise<Blob> {
  const { renderMarkdownImage } = await import('./export-image')
  return renderMarkdownImage(stageSource(completeHtml()))
}

const copyImage = () =>
  runExport(async () => {
    try {
      // 直接把 Promise 交给剪贴板，生成耗时较长也不会丢失用户手势
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': makeImage() })])
      notify('图片已复制，可直接粘贴到聊天窗口发送')
    } catch (err) {
      notify(`复制图片失败：${errorText(err)}`, true)
    }
  })

const saveImage = () =>
  runExport(async () => {
    try {
      const saved = await saveAs(makeImage(), `${baseName()}.png`, PNG_TYPES)
      if (saved || !('showSaveFilePicker' in window)) notify('已保存图片')
    } catch (err) {
      notify(`导出图片失败：${errorText(err)}`, true)
    }
  })

const copyRich = () =>
  runExport(async () => {
    try {
      const { copyRichText } = await import('./export-wechat')
      const { localImages } = await copyRichText(stageSource(completeHtml()))
      notify(
        localImages
          ? `已复制，粘贴到公众号编辑器即可；${localImages} 张本地图片需在编辑器里重新上传`
          : '已复制，粘贴到公众号、知乎等编辑器即可保留排版',
      )
    } catch (err) {
      notify(`复制失败：${errorText(err)}`, true)
    }
  })

const exportHtml = () =>
  runExport(async () => {
    try {
      const { buildStandaloneHtml } = await import('./export-html')
      const blob = completeHtml().then((h) => new Blob([buildStandaloneHtml({ ...stageSource(h), html: h }, baseName())], { type: 'text/html' }))
      const saved = await saveAs(blob, `${baseName()}.html`, HTML_TYPES)
      if (saved || !('showSaveFilePicker' in window)) notify('已导出 HTML')
    } catch (err) {
      notify(`导出 HTML 失败：${errorText(err)}`, true)
    }
  })

// ---------- 全局快捷键 / 拖放 / 离开提醒 ----------
function onGlobalKeydown(e: KeyboardEvent): void {
  if (!(e.metaKey || e.ctrlKey)) return
  const key = e.key.toLowerCase()
  if (key === 's') {
    e.preventDefault()
    void (e.shiftKey ? saveFileAs() : save())
  } else if (key === 'o') {
    e.preventDefault()
    void openFile()
  } else if (key === 'p') {
    e.preventDefault()
    exportPdf()
  } else if (key === '\\') {
    e.preventDefault()
    toggleOutlinePin()
  }
}

let dragDepth = 0
function onDragEnter(e: DragEvent): void {
  if (!e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  dragDepth++
  dragging.value = true
}
function onDragLeave(): void {
  if (--dragDepth <= 0) {
    dragDepth = 0
    dragging.value = false
  }
}
function onDragOver(e: DragEvent): void {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
}
async function onDrop(e: DragEvent): Promise<void> {
  e.preventDefault()
  dragDepth = 0
  dragging.value = false
  const item = [...(e.dataTransfer?.items ?? [])].find((i) => i.kind === 'file')
  if (!item) return
  // 拖进来的是图片且编辑区可见：当作粘贴图片处理
  if (item.type.startsWith('image/') && mode.value !== 'preview') {
    const file = item.getAsFile()
    if (file) void onPasteImage(file, (md) => (text.value += `\n${md}\n`))
    return
  }
  if (!confirmDiscard()) return
  // 必须在第一个 await 前同步取出，事件结束后 DataTransfer 会失效
  const handlePromise = item.getAsFileSystemHandle?.()
  const file = item.getAsFile()
  try {
    const h = await handlePromise
    if (h instanceof FileSystemFileHandle) {
      const f = await h.getFile()
      setDocument({ text: await f.text(), name: f.name, handle: h })
    } else if (file) {
      setDocument({ text: await file.text(), name: file.name })
    }
  } catch (err) {
    notify(`打开失败：${errorText(err)}`, true)
  }
}

function onBeforeUnload(e: BeforeUnloadEvent): void {
  if (dirty.value) e.preventDefault()
}

let watchTimer: number | undefined
onMounted(async () => {
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('pagehide', persist)
  recent.value = await listRecent()
  if (!(await restoreSession()) && !(await loadFromUrlParams())) setDocument({ text: WELCOME, name: '未命名.md' })
  watchTimer = window.setInterval(() => void checkExternalChange(), 2000)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('pagehide', persist)
  window.clearInterval(watchTimer)
  window.clearTimeout(peekTimer)
})

const saveState = computed(() => (externalText.value != null ? '外部已修改' : dirty.value ? '未保存' : handle.value || sourceUrl.value ? '已保存' : ''))
const recentLabel = (r: RecentFile) => (r.url ? decodeURIComponent(new URL(r.url).pathname) : r.name)
</script>

<template>
  <div
    class="app"
    :data-mode="mode"
    :data-dark="themeInfo.dark ? '' : undefined"
    @dragenter="onDragEnter"
    @dragleave="onDragLeave"
    @dragover="onDragOver"
    @drop="onDrop"
  >
    <header class="toolbar">
      <div class="file" :title="sourceUrl ? decodeURIComponent(sourceUrl) : fileName">
        <span class="file-name">{{ fileName }}</span>
        <span v-if="dirty" class="dirty" title="有未保存的修改">●</span>
      </div>

      <DropdownMenu ref="fileMenu" label="文件" title="新建、打开、最近文件、另存为">
        <button role="menuitem" @click="newDocument">新建</button>
        <button role="menuitem" @click="openFile">打开…<kbd>⌘O</kbd></button>
        <button role="menuitem" @click="saveFileAs">另存为…<kbd>⌘⇧S</kbd></button>
        <template v-if="recent.length">
          <div class="menu-sep" role="separator" />
          <p class="menu-title">最近文件</p>
          <button v-for="r in recent" :key="r.at" role="menuitem" class="recent" :title="recentLabel(r)" @click="openRecent(r)">
            {{ r.name }}<small>{{ r.url ? '本地文件地址' : '已授权文件' }}</small>
          </button>
          <button role="menuitem" class="muted" @click="clearRecentFiles">清空最近文件</button>
        </template>
      </DropdownMenu>
      <button title="保存 (Ctrl/⌘+S)" @click="save">保存</button>

      <div class="group modes" role="radiogroup" aria-label="视图">
        <button v-for="m in MODES" :key="m.value" role="radio" :aria-checked="mode === m.value" @click="mode = m.value">
          {{ m.label }}
        </button>
      </div>
      <DropdownMenu
        ref="outlineMenu"
        class="toggle"
        label="目录"
        title="目录的显示方式"
        :data-on="outlineMode !== 'off' ? '' : undefined"
        width="250px"
      >
        <button
          v-for="m in OUTLINE_MODES"
          :key="m.value"
          role="menuitemradio"
          :aria-checked="outlineMode === m.value"
          @click="setOutlineMode(m.value)"
        >
          {{ m.label }}<small v-if="m.desc">{{ m.desc }}</small>
        </button>
        <div class="menu-sep" role="separator" />
        <p class="menu-note">Ctrl/⌘ + \ 在固定展开和收起之间切换</p>
      </DropdownMenu>

      <ThemeMenu v-model="theme" />
      <AccentMenu
        v-if="themeInfo.accents"
        :theme-label="themeInfo.label"
        :presets="themeInfo.accents"
        :value="accent"
        :customized="accentCustomized"
        @change="setAccent"
      />

      <DropdownMenu ref="exportMenu" class="export-btn" :label="busy ? '导出中…' : '导出'" :disabled="busy" align="right" width="260px">
        <button role="menuitem" @click="copyRich">复制到公众号<small>带排版的富文本，也适用于知乎等编辑器</small></button>
        <button role="menuitem" @click="copyImage">复制图片<small>整篇长图，粘贴到聊天窗口直接发送</small></button>
        <button role="menuitem" @click="saveImage">保存为 PNG</button>
        <div class="menu-sep" role="separator" />
        <button role="menuitem" @click="exportPdf">导出 PDF<kbd>⌘P</kbd></button>
        <button role="menuitem" @click="exportWord">导出 Word<small>标题、表格、代码按主题配色</small></button>
        <button role="menuitem" @click="exportHtml">导出 HTML<small>单个网页文件，内嵌主题样式</small></button>
      </DropdownMenu>
    </header>

    <div v-if="externalText != null" class="banner" role="alert">
      「{{ fileName }}」已在其他程序中修改。
      <button @click="loadExternal">载入外部版本</button>
      <button @click="keepMine">保留我的修改</button>
    </div>

    <main class="workspace">
      <aside
        v-if="outlineMode !== 'off'"
        ref="outlineDock"
        class="outline-dock"
        :data-mode="outlineMode"
        :data-open="peekOpen ? '' : undefined"
        @pointerenter="onDockEnter"
        @pointerleave="onDockLeave"
        @focusin="onDockFocusIn"
        @focusout="onDockFocusOut"
        @keydown.esc="peekOpen = false"
      >
        <button
          v-if="outlineMode === 'peek'"
          class="outline-rail"
          title="目录（鼠标移上来展开，点击固定开 / 关）"
          :aria-expanded="peekOpen"
          @click="peekOpen = !peekOpen"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M3 8h7M3 12h9" /></svg>
          <span>目录</span>
        </button>
        <OutlinePane
          class="outline-pane"
          :mode="outlineMode"
          :items="outline"
          :active="activeHeading"
          @jump="jumpTo"
          @mode="outlineMode = $event"
        />
      </aside>
      <section class="pane editor-pane">
        <MdEditor
          v-if="editorWanted"
          ref="editor"
          v-model="text"
          :dark="!!themeInfo.dark"
          @scroll="onEditorScroll"
          @cursor="cursor = $event"
          @paste-image="onPasteImage"
        />
      </section>
      <section
        ref="previewPaneEl"
        class="pane preview-pane theme-surface"
        :data-theme="theme"
        :style="previewStyle"
        @scroll.passive="onPreviewScroll"
      >
        <div v-if="needFolder" class="banner folder-banner">
          文档里有相对路径的图片，需要授权访问它所在的文件夹才能显示。
          <button @click="authorizeFolder">授权文件夹</button>
        </div>
        <!-- html 已经 DOMPurify 消毒 -->
        <article class="markdown-body" v-html="html" />
      </section>
    </main>

    <footer class="status-bar">
      <span>{{ words }} 字</span>
      <span>阅读约 {{ Math.max(1, Math.round(words / 400)) }} 分钟</span>
      <span v-if="mode !== 'preview'">行 {{ cursor.line }}，列 {{ cursor.col }}</span>
      <span class="spacer" />
      <span v-if="docFolder" :title="`已授权文件夹：${docFolder.dir.name}`">📁 {{ docFolder.dir.name }}</span>
      <span v-if="saveState" :class="{ warn: saveState !== '已保存' }">{{ saveState }}</span>
    </footer>

    <div v-if="dragging" class="drop-hint">松开以打开 Markdown 文件</div>
    <div v-if="toast" class="toast" :class="{ error: toast.error }" role="status">{{ toast.text }}</div>
  </div>
</template>
