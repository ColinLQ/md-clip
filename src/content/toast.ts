// 页面顶部居中浮动提示，1.8s 自动消失；复用同一节点避免堆叠
let timer: number | undefined

export function showToast(text: string, opts: { error?: boolean } = {}): void {
  let box = document.getElementById('md-clip-toast')
  if (!box) {
    box = document.createElement('div')
    box.id = 'md-clip-toast'
    document.documentElement.appendChild(box) // 不依赖 body 就绪
  }
  box.textContent = text
  box.style.cssText = [
    'position:fixed',
    'top:16px',
    'left:50%',
    'transform:translateX(-50%)',
    'z-index:2147483647',
    'pointer-events:none', // 不拦截点击/不可成为点选目标
    'padding:8px 18px',
    'border-radius:8px',
    'font:14px/1.4 system-ui,sans-serif',
    'color:#fff',
    'white-space:nowrap',
    'box-shadow:0 4px 16px rgba(0,0,0,.25)',
    opts.error ? 'background:#c0392b' : 'background:#1f7a4d',
  ].join(';')
  window.clearTimeout(timer)
  timer = window.setTimeout(() => box.remove(), 1800)
}
