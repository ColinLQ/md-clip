<script setup lang="ts">
// Markdown 源码编辑器：CodeMirror 6。
// 行号、Markdown 语法高亮（代码块按语言按需加载）、查找替换（⌘F / ⌘⌥F）、自动换行、括号匹配、
// ⌘B / ⌘I 加粗斜体、Tab 缩进、粘贴图片（交给外部保存后插入链接）。
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor } from '@codemirror/view'
import { Compartment, EditorSelection, EditorState } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { bracketMatching, HighlightStyle, syntaxHighlighting, defaultHighlightStyle, indentOnInput } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { yamlFrontmatter } from '@codemirror/lang-yaml'
import { tags as t } from '@lezer/highlight'

const props = defineProps<{ modelValue: string; dark?: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [value: string]
  /** 视口顶部所在的源码行（从 0 起，带小数，滚动同步用） */
  scroll: [line: number]
  cursor: [pos: { line: number; col: number }]
  /** 粘贴了图片：外部保存后返回要插入的 Markdown，返回 null 则不插入 */
  pasteImage: [file: File, insert: (markdown: string) => void]
}>()

const host = ref<HTMLElement>()
let view: EditorView | null = null
const themeSlot = new Compartment()
/** 外部写入内容时不回传 update:modelValue */
let applyingExternal = false

/** 用页面 CSS 变量着色，深浅色跟随编辑器页面 */
const markdownHighlight = HighlightStyle.define([
  { tag: t.heading1, fontWeight: '700', fontSize: '1.25em', color: 'var(--cm-heading)' },
  { tag: t.heading2, fontWeight: '700', fontSize: '1.15em', color: 'var(--cm-heading)' },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], fontWeight: '700', color: 'var(--cm-heading)' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--cm-link)' },
  { tag: t.quote, color: 'var(--cm-muted)', fontStyle: 'italic' },
  { tag: t.monospace, color: 'var(--cm-code)' },
  { tag: [t.processingInstruction, t.contentSeparator], color: 'var(--cm-mark)' },
  { tag: t.meta, color: 'var(--cm-muted)' },
  // YAML 前置信息
  { tag: [t.definition(t.propertyName), t.propertyName], color: 'var(--cm-mark)' },
  { tag: [t.string, t.number, t.bool, t.null], color: 'var(--cm-link)' },
])

const baseTheme = (dark: boolean) =>
  EditorView.theme(
    {
      '&': { height: '100%', fontSize: '14px', backgroundColor: 'transparent', color: 'var(--text)' },
      '.cm-scroller': { fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, 'PingFang SC', monospace", lineHeight: '1.7' },
      '.cm-content': { padding: '20px 0', maxWidth: 'var(--cm-max-width, none)', margin: '0 auto', caretColor: 'var(--accent)' },
      '.cm-line': { padding: '0 24px 0 12px' },
      '.cm-gutters': { backgroundColor: 'transparent', border: 'none', color: 'var(--cm-muted)', opacity: '.6' },
      '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--cm-active-line)' },
      '&.cm-focused': { outline: 'none' },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--cm-selection) !important' },
      '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--text)', borderColor: 'var(--border)' },
      '.cm-searchMatch': { backgroundColor: 'var(--cm-search)' },
    },
    { dark },
  )

/** 在选区两侧加标记（加粗、斜体）；无选区时光标停在中间 */
function wrapWith(marker: string) {
  return (v: EditorView): boolean => {
    v.dispatch(
      v.state.changeByRange((range) => {
        const text = v.state.sliceDoc(range.from, range.to)
        return {
          changes: { from: range.from, to: range.to, insert: `${marker}${text}${marker}` },
          range: text
            ? EditorSelection.range(range.from, range.to + marker.length * 2)
            : EditorSelection.cursor(range.from + marker.length),
        }
      }),
    )
    return true
  }
}

function topLine(v: EditorView): number {
  const scrollerTop = v.scrollDOM.getBoundingClientRect().top
  const height = Math.max(0, scrollerTop - v.documentTop)
  const block = v.lineBlockAtHeight(height)
  const line = v.state.doc.lineAt(block.from).number - 1
  return line + Math.min(1, Math.max(0, (height - block.top) / Math.max(1, block.height)))
}

onMounted(() => {
  view = new EditorView({
    parent: host.value!,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        dropCursor(),
        indentOnInput(),
        bracketMatching(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        // 文件开头的 --- YAML 前置信息按 YAML 高亮，其余按 Markdown
        yamlFrontmatter({ content: markdown({ base: markdownLanguage, codeLanguages: languages }) }),
        syntaxHighlighting(markdownHighlight),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        themeSlot.of(baseTheme(!!props.dark)),
        keymap.of([
          { key: 'Mod-b', run: wrapWith('**') },
          { key: 'Mod-i', run: wrapWith('*') },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
        ]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !applyingExternal) emit('update:modelValue', u.state.doc.toString())
          if (u.selectionSet || u.docChanged) {
            const head = u.state.selection.main.head
            const line = u.state.doc.lineAt(head)
            emit('cursor', { line: line.number, col: head - line.from + 1 })
          }
        }),
        EditorView.domEventHandlers({
          scroll: (_e, v) => emit('scroll', topLine(v)),
          paste: (e, v) => {
            const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
            if (!file) return false
            e.preventDefault()
            const at = v.state.selection.main
            emit('pasteImage', file, (md) => {
              v.dispatch({ changes: { from: at.from, to: at.to, insert: md }, selection: { anchor: at.from + md.length } })
              v.focus()
            })
            return true
          },
        }),
      ],
    }),
  })
})

// 外部替换内容（打开文件、恢复等）
watch(
  () => props.modelValue,
  (value) => {
    if (!view || value === view.state.doc.toString()) return
    applyingExternal = true
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })
    applyingExternal = false
  },
)
watch(
  () => props.dark,
  (dark) => view?.dispatch({ effects: themeSlot.reconfigure(baseTheme(!!dark)) }),
)

onBeforeUnmount(() => view?.destroy())

defineExpose({
  focus: () => view?.focus(),
  /** 把第 line 行（从 0 起，可带小数）滚到视口顶部 */
  scrollToLine(line: number): void {
    if (!view) return
    const doc = view.state.doc
    const n = Math.min(doc.lines, Math.max(1, Math.floor(line) + 1))
    const block = view.lineBlockAt(doc.line(n).from)
    const offset = view.documentTop - view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.scrollTop
    view.scrollDOM.scrollTop = block.top + offset + (line - Math.floor(line)) * block.height
  },
  /** 光标移到第 line 行（从 0 起）并居中显示 */
  revealLine(line: number): void {
    if (!view) return
    const doc = view.state.doc
    const pos = doc.line(Math.min(doc.lines, Math.max(1, line + 1))).from
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 20 }) })
  },
})
</script>

<template>
  <div ref="host" class="md-editor" />
</template>
