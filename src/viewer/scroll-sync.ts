// 编辑区 ⇄ 预览区滚动同步：按渲染结果里顶层块的 data-line（源文件行号）对齐，
// 两个相邻块之间按比例插值。比按滚动百分比对齐准确得多（图片、表格多时也不会错位）。

type Block = { line: number; top: number }

/** 预览里各顶层块的源码行号与相对滚动容器顶部的位置（按行号递增） */
function collectBlocks(pane: HTMLElement): Block[] {
  const paneTop = pane.getBoundingClientRect().top - pane.scrollTop
  const blocks: Block[] = []
  for (const el of pane.querySelectorAll<HTMLElement>('.markdown-body [data-line]')) {
    const line = Number(el.dataset.line)
    if (blocks.length && line <= blocks[blocks.length - 1].line) continue
    blocks.push({ line, top: el.getBoundingClientRect().top - paneTop })
  }
  return blocks
}

const FOCUS_OFFSET = 12 // 让对齐点稍低于顶部边缘，看起来更自然

/** 源码行（可带小数）→ 预览的 scrollTop */
export function previewTopForLine(pane: HTMLElement, line: number): number {
  const blocks = collectBlocks(pane)
  if (!blocks.length || line <= blocks[0].line) return 0
  let i = blocks.length - 1
  while (i > 0 && blocks[i].line > line) i--
  const a = blocks[i]
  const b = blocks[i + 1]
  const end = b ?? { line: a.line + 1, top: pane.scrollHeight }
  const ratio = Math.min(1, (line - a.line) / Math.max(1, end.line - a.line))
  return Math.max(0, a.top + ratio * (end.top - a.top) - FOCUS_OFFSET)
}

/** 预览的 scrollTop → 源码行（可带小数） */
export function lineForPreviewTop(pane: HTMLElement, scrollTop: number): number {
  const blocks = collectBlocks(pane)
  const y = scrollTop + FOCUS_OFFSET
  if (!blocks.length || y <= blocks[0].top) return 0
  let i = blocks.length - 1
  while (i > 0 && blocks[i].top > y) i--
  const a = blocks[i]
  const b = blocks[i + 1]
  if (!b) return a.line
  return a.line + ((y - a.top) / Math.max(1, b.top - a.top)) * (b.line - a.line)
}

/**
 * 防止互相触发：程序滚动一侧后，短时间内忽略那一侧的滚动事件。
 * 返回 lock(side) 与 locked(side)。
 */
export function createScrollLock(ms = 120) {
  const until: Record<'editor' | 'preview', number> = { editor: 0, preview: 0 }
  return {
    lock: (side: 'editor' | 'preview') => (until[side] = performance.now() + ms),
    locked: (side: 'editor' | 'preview') => performance.now() < until[side],
  }
}
