// 离屏舞台：按当前主题、主题色把渲染结果排版出来（参与布局但不可见），供导出图片、复制到公众号使用。
export type StageSource = {
  /** 已消毒、资源已加载完的渲染结果（可以是还在生成的 Promise，便于先占住剪贴板的用户手势） */
  html: string | Promise<string>
  theme: string
  /** 行内样式（主题色变量），与预览区一致 */
  style?: Record<string, string>
}

/** 等图片加载的上限，加载不出的图片留空 */
const IMAGE_WAIT_MS = 10_000

export async function withStage<T>(src: StageSource, fn: (stage: HTMLElement, article: HTMLElement) => Promise<T>): Promise<T> {
  const html = await src.html
  const holder = document.createElement('div')
  holder.className = 'export-holder'
  const stage = document.createElement('div')
  stage.className = 'export-stage theme-surface'
  stage.dataset.theme = src.theme
  for (const [k, v] of Object.entries(src.style ?? {})) stage.style.setProperty(k, v)
  const article = document.createElement('article')
  article.className = 'markdown-body'
  article.innerHTML = html
  stage.append(article)
  holder.append(stage)
  document.body.append(holder)
  try {
    // 渲染结果里的图片是 loading=lazy，离屏舞台中靠下的图片永远不会开始加载，必须改为立即加载
    const images = [...article.querySelectorAll('img')]
    for (const img of images) img.loading = 'eager'
    const timeout = new Promise((r) => setTimeout(r, IMAGE_WAIT_MS))
    await Promise.race([Promise.all(images.map((img) => img.decode().catch(() => undefined))), timeout])
    return await fn(stage, article)
  } finally {
    holder.remove()
  }
}
