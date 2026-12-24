// 声明式 content script：只在 file:// 打开的 .md 文件上运行。
// Chrome 把本地 Markdown 当纯文本显示在 <pre> 里；把原文交给 background，切换到编辑器渲染。
// 不 import 任何模块，保持脚本极小。
const pre = document.body?.querySelector(':scope > pre')
if (pre) {
  chrome.runtime
    .sendMessage({ type: 'OPEN_LOCAL_MARKDOWN', payload: { url: location.href, text: pre.textContent ?? '' } })
    .catch((err: unknown) => console.warn('[md-clip] 无法切换到 Markdown 渲染视图：', err))
}

export {}
