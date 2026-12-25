// 选取模式：单一 overlay div 跟随鼠标高亮元素（不改页面元素样式），
// 捕获阶段拦截点击与按键。↑ 扩大到父元素、↓ 缩回、Enter 复制当前高亮、Esc 退出。
// overlay 存处理器引用，退出时成对移除。
let picking = false
let overlay: HTMLDivElement | null = null
let label: HTMLDivElement | null = null
/** 当前高亮的元素；↑ 扩大时把原来的压栈，↓ 时弹回 */
let current: Element | null = null
let history: Element[] = []

const OVERLAY_CSS = [
  'position:fixed',
  'z-index:2147483646', // toast 之下，其余之上
  'pointer-events:none',
  'border:2px solid #1a73e8',
  'background:rgba(26,115,232,.12)',
  'border-radius:2px',
  'box-sizing:border-box',
].join(';')

const LABEL_CSS = [
  'position:absolute',
  'left:-2px',
  'bottom:100%',
  'max-width:420px',
  'padding:2px 6px',
  'border-radius:3px 3px 0 0',
  'background:#1a73e8',
  'color:#fff',
  'font:12px/1.5 ui-monospace,Menlo,Consolas,monospace',
  'white-space:nowrap',
  'overflow:hidden',
  'text-overflow:ellipsis',
].join(';')

/** 标签文字：tag#id.class（尺寸）+ 操作提示 */
function describe(el: Element): string {
  const id = el.id ? `#${el.id}` : ''
  const cls = [...el.classList].slice(0, 2).map((c) => `.${c}`).join('')
  const { width, height } = el.getBoundingClientRect()
  return `${el.tagName.toLowerCase()}${id}${cls}  ${Math.round(width)}×${Math.round(height)}  ↑扩大 ↓缩小 Enter复制`
}

function highlight(target: Element): void {
  if (!overlay || !label) return
  current = target
  const rect = target.getBoundingClientRect()
  overlay.style.display = 'block'
  overlay.style.top = `${rect.top}px`
  overlay.style.left = `${rect.left}px`
  overlay.style.width = `${rect.width}px`
  overlay.style.height = `${rect.height}px`
  label.textContent = describe(target)
  // 元素贴近页面顶部时标签放到框内，避免看不见
  label.style.bottom = rect.top < 22 ? 'auto' : '100%'
  label.style.top = rect.top < 22 ? '0' : 'auto'
}

/** 可选目标：真实元素，排除 overlay 自身与 html/body（防误选整页） */
function isSelectable(t: EventTarget | null): t is Element {
  if (!(t instanceof Element)) return false
  if (t === overlay || t === label) return false
  return t.tagName !== 'HTML' && t.tagName !== 'BODY'
}

export function isPicking(): boolean {
  return picking
}

export function startPicker(onPick: (el: Element) => void): void {
  if (picking) return
  picking = true
  current = null
  history = []

  overlay = document.createElement('div')
  overlay.id = 'md-clip-picker-overlay'
  overlay.style.cssText = `${OVERLAY_CSS};display:none`
  label = document.createElement('div')
  label.style.cssText = LABEL_CSS
  overlay.append(label)
  document.documentElement.appendChild(overlay)

  const pick = (target: Element): void => {
    stopPicker()
    onPick(target)
  }
  const onMove = (e: MouseEvent): void => {
    if (!isSelectable(e.target) || e.target === current) return
    history = []
    highlight(e.target)
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      stopPicker()
    } else if (e.key === 'ArrowUp' && current) {
      e.preventDefault()
      const parent = current.parentElement
      if (isSelectable(parent)) {
        history.push(current)
        highlight(parent)
      }
    } else if (e.key === 'ArrowDown' && history.length) {
      e.preventDefault()
      highlight(history.pop()!)
    } else if (e.key === 'Enter' && current) {
      e.preventDefault()
      pick(current)
    }
  }
  const onClick = (e: MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    // 用键盘扩大过选区时，点击确认的是当前高亮的元素
    const target = history.length && current ? current : e.target
    if (isSelectable(target)) pick(target)
  }
  const onScroll = (): void => {
    if (current) highlight(current)
  }
  const handlers: [string, EventListener][] = [
    ['mousemove', onMove as EventListener],
    ['keydown', onKey as EventListener],
    ['click', onClick as EventListener],
    ['scroll', onScroll],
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
  label = null
  current = null
  history = []
}
