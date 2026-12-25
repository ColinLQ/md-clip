<script setup lang="ts">
// Markdown 编辑器页面：打开本地文件渲染、分栏在线编辑、保存回原文件、导出 PDF / Word / 图片。
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { localDocKey } from '../shared/messages'
import {
  fileNameFromUrl,
  isAbort,
  pickMarkdownFile,
  readFileUrl,
  replaceExt,
  saveAs,
  writeToHandle,
} from './file-io'
import { renderMarkdown } from './markdown'
import { loadHandle, loadSnapshot, readIfPermitted, saveHandle, saveSnapshot } from './session'
import { THEMES, THEME_GROUPS, loadAccents, loadTheme, saveAccents, saveTheme } from './themes'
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

const WELCOME = `# 欢迎使用 md-clip Markdown 编辑器

- 点击 **打开**，或把 \`.md\` 文件拖进窗口
- 在浏览器里直接打开本地 \`file:///…/xxx.md\` 也会自动渲染
- 左侧编辑、右侧实时预览；\`Ctrl/⌘ + S\` 保存回原文件
- 右上角可 **导出 PDF**、**导出 Word**，或 **导出图片** 直接复制发送

\`\`\`js
console.log('Hello, Markdown!')
\`\`\`

| 功能 | 快捷键 |
| --- | --- |
| 保存 | Ctrl/⌘ + S |
| 另存为 | Ctrl/⌘ + Shift + S |
| 打开 | Ctrl/⌘ + O |
| 加粗 / 斜体 | Ctrl/⌘ + B / I |
`

const text = ref('')
const savedText = ref('')
const fileName = ref('未命名.md')
const sourceUrl = ref('') // file:// 来源，用于补全相对图片路径
const handle = shallowRef<FileSystemFileHandle | null>(null)
const MODE_KEY = 'md-clip:view-mode'
const storedMode = localStorage.getItem(MODE_KEY)
/** 用户选过的视图模式（刷新、重新打开都沿用）；没选过时按场景给默认值 */
const preferredMode = MODES.some((m) => m.value === storedMode) ? (storedMode as Mode) : null
const mode = ref<Mode>(preferredMode ?? 'split')
watch(mode, (m) => localStorage.setItem(MODE_KEY, m))
const theme = ref<ThemeId>(loadTheme())
const themeInfo = computed(() => THEMES.find((t) => t.id === theme.value) ?? THEMES[0])
const themeMenuEl = ref<HTMLElement>()
watch(theme, saveTheme)

function pickTheme(id: ThemeId): void {
  theme.value = id
  themeMenuEl.value?.hidePopover()
}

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
const html = ref('')
const busy = ref(false)
const dragging = ref(false)
const toast = ref<{ text: string; error: boolean } | null>(null)

const imageMenuEl = ref<HTMLElement>()
const editorEl = ref<HTMLTextAreaElement>()
const previewPaneEl = ref<HTMLElement>()

const dirty = computed(() => text.value !== savedText.value)

// ---------- 渲染（输入防抖） ----------
let renderTimer: number | undefined
function render(): void {
  html.value = renderMarkdown(text.value, { baseUrl: sourceUrl.value || undefined })
}
watch(text, () => {
  window.clearTimeout(renderTimer)
  renderTimer = window.setTimeout(render, 80)
})
watch([fileName, dirty], () => {
  document.title = `${dirty.value ? '● ' : ''}${fileName.value} · md-clip`
})

// ---------- 提示 ----------
let toastTimer: number | undefined
function notify(message: string, error = false): void {
  toast.value = { text: message, error }
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = null), error ? 4000 : 2200)
}
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// ---------- 载入文档 ----------
function setDocument(doc: { text: string; name: string; handle?: FileSystemFileHandle | null; url?: string }): void {
  text.value = doc.text
  savedText.value = doc.text
  fileName.value = doc.name
  handle.value = doc.handle ?? null
  sourceUrl.value = doc.url ?? ''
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
  const snap = loadSnapshot()
  if (!snap) return false
  const src = new URLSearchParams(location.search).get('src')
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

async function loadFromUrlParams(): Promise<boolean> {
  const params = new URLSearchParams(location.search)
  const src = params.get('src')
  if (!src) return false
  let content: string | undefined
  try {
    content = await readFileUrl(src) // 按 UTF-8 重新读，避免页面编码识别错误
  } catch {
    const id = params.get('doc')
    if (id) {
      const key = localDocKey(id)
      const stored = (await chrome.storage.session.get(key))[key] as { text?: string } | undefined
      content = stored?.text
    }
  }
  if (content == null) {
    notify('无法读取该文件：请在扩展详情页开启「允许访问文件网址」', true)
    return false
  }
  setDocument({ text: content, name: fileNameFromUrl(src), url: src })
  if (!preferredMode) mode.value = 'preview'
  return true
}

async function openFile(): Promise<void> {
  if (!confirmDiscard()) return
  try {
    const picked = await pickMarkdownFile()
    if (picked) setDocument({ text: await picked.file.text(), name: picked.file.name, handle: picked.handle })
  } catch (err) {
    notify(`打开失败：${errorText(err)}`, true)
  }
}

// ---------- 保存 ----------
async function save(): Promise<void> {
  if (!handle.value) return saveFileAs()
  try {
    await writeToHandle(handle.value, text.value)
    savedText.value = text.value
    notify(`已保存 ${fileName.value}`)
  } catch (err) {
    if (!isAbort(err)) notify(`保存失败：${errorText(err)}`, true)
  }
}

async function saveFileAs(): Promise<void> {
  try {
    const content = text.value
    const newHandle = await saveAs(content, fileName.value)
    if (!newHandle) return
    handle.value = newHandle
    fileName.value = newHandle.name
    savedText.value = content
    notify(`已保存 ${newHandle.name}`)
  } catch (err) {
    notify(`保存失败：${errorText(err)}`, true)
  }
}

// ---------- 导出 ----------
function exportPdf(): void {
  render() // 确保预览是最新内容（打印样式只输出预览区）
  const prevTitle = document.title
  document.title = replaceExt(fileName.value, '') // 作为 PDF 默认文件名
  window.print()
  document.title = prevTitle
}

async function exportWord(): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    const title = replaceExt(fileName.value, '')
    const { markdownHtmlToDocx } = await import('./export-docx') // 体积大，按需加载
    const { blob, missingImages } = await markdownHtmlToDocx(
      renderMarkdown(text.value, { baseUrl: sourceUrl.value || undefined }),
      title,
    )
    const saved = await saveAs(blob, `${title}.docx`, DOCX_TYPES)
    if (saved || !('showSaveFilePicker' in window)) {
      notify(missingImages ? `已导出 Word，${missingImages} 张图片无法读取未嵌入` : '已导出 Word')
    }
  } catch (err) {
    notify(`导出 Word 失败：${errorText(err)}`, true)
  } finally {
    busy.value = false
  }
}

/** 按当前主题、主题色生成长图（截图库按需加载） */
async function makeImage(): Promise<Blob> {
  render()
  const { renderMarkdownImage } = await import('./export-image')
  return renderMarkdownImage({ html: html.value, theme: theme.value, style: previewStyle.value })
}

async function copyImage(): Promise<void> {
  imageMenuEl.value?.hidePopover()
  if (busy.value) return
  busy.value = true
  try {
    // 直接把 Promise 交给剪贴板，生成耗时较长也不会丢失用户手势
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': makeImage() })])
    notify('图片已复制，可直接粘贴到聊天窗口发送')
  } catch (err) {
    notify(`复制图片失败：${errorText(err)}`, true)
  } finally {
    busy.value = false
  }
}

async function saveImage(): Promise<void> {
  imageMenuEl.value?.hidePopover()
  if (busy.value) return
  busy.value = true
  try {
    const saved = await saveAs(makeImage(), `${replaceExt(fileName.value, '')}.png`, PNG_TYPES)
    if (saved || !('showSaveFilePicker' in window)) notify('已保存图片')
  } catch (err) {
    notify(`导出图片失败：${errorText(err)}`, true)
  } finally {
    busy.value = false
  }
}

// ---------- 编辑器 ----------
/** 用 insertText 修改，保留浏览器原生撤销栈 */
function insertText(value: string): void {
  editorEl.value?.focus()
  document.execCommand('insertText', false, value)
}

function wrapSelection(marker: string): void {
  const el = editorEl.value
  if (!el) return
  const { selectionStart: s, selectionEnd: e } = el
  const selected = el.value.slice(s, e)
  insertText(`${marker}${selected}${marker}`)
  if (!selected) el.setSelectionRange(s + marker.length, s + marker.length)
}

function onEditorKeydown(e: KeyboardEvent): void {
  const mod = e.metaKey || e.ctrlKey
  if (e.key === 'Tab' && !mod) {
    e.preventDefault()
    insertText('  ')
  } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'b') {
    e.preventDefault()
    wrapSelection('**')
  } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'i') {
    e.preventDefault()
    wrapSelection('*')
  }
}

/** 分栏时按比例同步预览滚动 */
function onEditorScroll(): void {
  const ed = editorEl.value
  const pv = previewPaneEl.value
  if (!ed || !pv || mode.value !== 'split') return
  const ratio = ed.scrollTop / Math.max(1, ed.scrollHeight - ed.clientHeight)
  pv.scrollTop = ratio * (pv.scrollHeight - pv.clientHeight)
}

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
  if (!item || !confirmDiscard()) return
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

onMounted(async () => {
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('pagehide', persist)
  if (!(await restoreSession()) && !(await loadFromUrlParams())) setDocument({ text: WELCOME, name: '未命名.md' })
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('pagehide', persist)
})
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
      <div class="file" :title="sourceUrl || fileName">
        <span class="file-name">{{ fileName }}</span>
        <span v-if="dirty" class="dirty" title="有未保存的修改">●</span>
      </div>

      <div class="group">
        <button title="打开本地 Markdown 文件 (Ctrl/⌘+O)" @click="openFile">打开</button>
        <button title="保存 (Ctrl/⌘+S)" @click="save">保存</button>
        <button title="另存为 (Ctrl/⌘+Shift+S)" @click="saveFileAs">另存为</button>
      </div>

      <div class="group modes" role="radiogroup" aria-label="视图">
        <button
          v-for="m in MODES"
          :key="m.value"
          role="radio"
          :aria-checked="mode === m.value"
          @click="mode = m.value"
        >
          {{ m.label }}
        </button>
      </div>

      <button class="theme-btn" popovertarget="themeMenu" title="预览主题（导出 PDF 时沿用）">
        主题：{{ themeInfo.label }} <span class="chev" aria-hidden="true">▾</span>
      </button>
      <div id="themeMenu" ref="themeMenuEl" class="theme-menu" popover>
        <template v-for="group in THEME_GROUPS" :key="group">
          <h3>{{ group }}</h3>
          <div class="theme-grid" role="radiogroup" :aria-label="`${group}主题`">
            <button
              v-for="t in THEMES.filter((x) => x.group === group)"
              :key="t.id"
              class="theme-card"
              role="radio"
              :aria-checked="theme === t.id"
              @click="pickTheme(t.id)"
            >
              <span class="theme-thumb theme-surface" :data-theme="t.id" aria-hidden="true">
                <span class="markdown-body">
                  <h1>标题 Title</h1>
                  <p>正文示例，<strong>重点</strong>与<a>链接</a>。</p>
                  <section class="md-section">
                    <h2 data-num="1" data-num-pad="01">小节</h2>
                    <blockquote><p>引用一段话</p></blockquote>
                    <pre data-lang="js"><code><span class="hljs-keyword">const</span> a = <span class="hljs-number">1</span></code></pre>
                  </section>
                </span>
              </span>
              <span class="meta">
                <span class="name">{{ t.label }}</span>
                <span class="desc">{{ t.desc }}</span>
              </span>
            </button>
          </div>
        </template>
      </div>

      <template v-if="themeInfo.accents">
        <button class="accent-btn" popovertarget="accentMenu" :title="`${themeInfo.label}主题的主题色`">
          <span class="swatch" :style="{ background: accent }" aria-hidden="true" />主题色
        </button>
        <div id="accentMenu" class="accent-menu" popover>
          <div class="swatches" role="radiogroup" aria-label="预设主题色">
            <button
              v-for="(c, i) in themeInfo.accents"
              :key="c"
              class="swatch-btn"
              role="radio"
              :aria-checked="accent === c"
              :aria-label="i === 0 ? `${c}（默认）` : c"
              :title="i === 0 ? '默认' : c"
              :style="{ '--c': c }"
              @click="setAccent(c)"
            />
          </div>
          <label class="custom-color">
            <input type="color" :value="accent" @input="setAccent(($event.target as HTMLInputElement).value)" />
            自定义颜色
          </label>
          <button class="reset" :disabled="!accentCustomized" @click="setAccent(null)">恢复默认</button>
        </div>
      </template>

      <div class="group">
        <button class="image-btn" popovertarget="imageMenu" :disabled="busy" title="把预览导出为一张长图">
          导出图片 <span class="chev" aria-hidden="true">▾</span>
        </button>
        <div id="imageMenu" ref="imageMenuEl" class="image-menu" popover>
          <button @click="copyImage">复制图片<small>粘贴到微信、飞书等直接发送</small></button>
          <button @click="saveImage">保存为 PNG<small>按当前主题、主题色生成长图</small></button>
        </div>
        <button title="在打印对话框中选择「另存为 PDF」(Ctrl/⌘+P)" @click="exportPdf">导出 PDF</button>
        <button :disabled="busy" title="导出 Word (.docx)" @click="exportWord">
          {{ busy ? '导出中…' : '导出 Word' }}
        </button>
      </div>
    </header>

    <main class="workspace">
      <section class="pane editor-pane">
        <textarea
          ref="editorEl"
          v-model="text"
          spellcheck="false"
          placeholder="在这里输入 Markdown…"
          @keydown="onEditorKeydown"
          @scroll="onEditorScroll"
        />
      </section>
      <section
        ref="previewPaneEl"
        class="pane preview-pane theme-surface"
        :data-theme="theme"
        :style="previewStyle"
      >
        <!-- html 已经 DOMPurify 消毒 -->
        <article class="markdown-body" v-html="html" />
      </section>
    </main>

    <div v-if="dragging" class="drop-hint">松开以打开 Markdown 文件</div>
    <div v-if="toast" class="toast" :class="{ error: toast.error }" role="status">{{ toast.text }}</div>
  </div>
</template>
