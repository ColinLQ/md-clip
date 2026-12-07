// 选取模式：单一 overlay div 跟随鼠标高亮元素（不改页面元素样式），
// 捕获阶段拦截点击与 Esc。overlay 存处理器引用，退出时成对移除。
let picking = false
let overlay: HTMLDivElement | null = null

const OVERLAY_CSS = [
  'position:fixed',
  'z-index:2147483646', // toast 之下，其余之上
  'pointer-events:none',
  'border:2px solid #1a73e8',
  'background:rgba(26,115,232,.12)',
  'border-radius:2px',
].join(';')

function positionOverlay(target: Element): void {
  if (!overlay) return
  const rect = target.getBoundingClientRect()
  overlay.style.display = 'block'
  overlay.style.top = `${rect.top}px`
  overlay.style.left = `${rect.left}px`
  overlay.style.width = `${rect.width}px`
  overlay.style.height = `${rect.height}px`
}

/** 可选目标：真实元素，排除 overlay 自身与 html/body（防误选整页） */
function isSelectable(t: EventTarget | null): t is Element {
  if (!(t instanceof Element)) return false
  if (t === overlay) return false
  return t.tagName !== 'HTML' && t.tagName !== 'BODY'
}

export function isPicking(): boolean {
  return picking
}

export function startPicker(onPick: (el: Element) => void): void {
  if (picking) return
  picking = true

  overlay = document.createElement('div')
  overlay.id = 'md-clip-picker-overlay'
  overlay.style.cssText = `${OVERLAY_CSS};display:none`
  document.documentElement.appendChild(overlay)

  const onMove = (e: MouseEvent): void => {
    if (isSelectable(e.target)) positionOverlay(e.target)
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') stopPicker()
  }
  const onClick = (e: MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    if (!isSelectable(e.target)) return
    const target = e.target
    stopPicker()
    onPick(target)
  }
  const handlers: [string, EventListener][] = [
    ['mousemove', onMove as EventListener],
    ['keydown', onKey as EventListener],
    ['click', onClick as EventListener],
  ]
  for (const [type, fn] of handlers) window.addEventListener(type, fn, true)
  ;(overlay as unknown as { __mdClipHandlers: [string, EventListener][] }).__mdClipHandlers = handlers
}

export function stopPicker(): void {
  if (!picking) return
  picking = false
  const handlers =
    (overlay as unknown as { __mdClipHandlers?: [string, EventListener][] })?.__mdClipHandlers ?? []
  for (const [type, fn] of handlers) window.removeEventListener(type, fn, true)
  overlay?.remove()
  overlay = null
}
