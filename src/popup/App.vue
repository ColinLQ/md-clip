<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { isLocalMarkdownUrl, sendMessage, viewerUrl } from '../shared/messages'
import type { CopyResult } from '../shared/messages'

const status = ref('')
const busy = ref(false)

async function copyArticle(): Promise<void> {
  busy.value = true
  // content 回复的是 CopyResult（{chars,markdown} | {active}），sendMessage 签名为 unknown，这里收窄
  const res = (await sendMessage('COPY_ARTICLE')) as CopyResult
  if (res.ok && 'chars' in res.data) {
    try {
      await navigator.clipboard.writeText(res.data.markdown ?? '')
      status.value = `✓ 已复制 ${res.data.chars} 字`
    } catch {
      status.value = '✗ 剪贴板写入失败，请重试'
    }
  } else {
    status.value = `✗ ${res.ok ? '正文为空' : res.error}`
  }
  busy.value = false
}

// 本地 Markdown：是否已开启「允许访问文件网址」、当前标签页是否是本地 .md 文件
const fileAccess = ref(true)
const currentMdTab = ref<{ id: number; url: string } | null>(null)

onMounted(async () => {
  fileAccess.value = await chrome.extension.isAllowedFileSchemeAccess()
  // 点击工具栏图标打开 popup 时 activeTab 授权当前标签页，可读取其地址
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (tab?.id != null && isLocalMarkdownUrl(tab.url)) currentMdTab.value = { id: tab.id, url: tab.url! }
})

/** 当前是本地 .md 页面则在原标签页渲染它，否则新开空白编辑器 */
async function openEditor(): Promise<void> {
  const md = currentMdTab.value
  if (md && fileAccess.value) await chrome.tabs.update(md.id, { url: viewerUrl(md.url) })
  else await chrome.tabs.create({ url: viewerUrl() })
  window.close()
}

/** 打开本扩展的详情页，让用户开启「允许访问文件网址」 */
async function openExtensionSettings(): Promise<void> {
  await chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` })
  window.close()
}

/** 提取正文（带标题、来源等前置信息）在编辑器新标签页打开，可继续编辑、导出 */
async function clipToEditor(): Promise<void> {
  busy.value = true
  const res = await sendMessage('CLIP_TO_EDITOR')
  if (res.ok) window.close()
  else {
    status.value = `✗ ${res.error}`
    busy.value = false
  }
}

async function togglePicker(): Promise<void> {
  busy.value = true
  const res = (await sendMessage('TOGGLE_PICKER')) as CopyResult
  status.value =
    res.ok && 'active' in res.data
      ? res.data.active
        ? '✓ 选取模式已开启：点击节点复制，↑ 扩大选区，Esc 退出'
        : '✓ 已退出选取模式'
      : `✗ ${res.ok ? '未知响应' : res.error}`
  busy.value = false
}
</script>

<template>
  <main class="pop">
    <h1>md-clip</h1>
    <button :disabled="busy" @click="copyArticle">复制正文</button>
    <button :disabled="busy" @click="togglePicker">选择节点复制</button>
    <button :disabled="busy" @click="clipToEditor">剪藏到编辑器</button>
    <button @click="openEditor">
      {{ currentMdTab && fileAccess ? '渲染当前 Markdown 文件' : '打开 Markdown 编辑器' }}
    </button>
    <div v-if="!fileAccess" class="warn">
      <p>
        未开启「允许访问文件网址」，本地 .md 文件无法自动渲染{{ currentMdTab ? '（包括当前页面）' : '' }}。
      </p>
      <button class="warn-btn" @click="openExtensionSettings">去开启</button>
      <p class="warn-hint">在打开的页面中打开「允许访问文件网址」开关，然后刷新 .md 页面</p>
    </div>
    <p class="status">{{ status }}</p>
    <p class="hint">快捷键 Cmd/Ctrl+Shift+M：复制正文</p>
    <p class="hint">在浏览器打开本地 .md 文件会自动渲染</p>
  </main>
</template>

<style>
.pop { width: 240px; padding: 14px; font: 13px/1.5 system-ui, sans-serif; color: #222; }
h1 { font-size: 15px; margin: 0 0 10px; }
button { display: block; width: 100%; margin-bottom: 8px; padding: 8px 0; border: 1px solid #d0d4da; border-radius: 6px; background: #f6f7f9; font-size: 13px; cursor: pointer; }
button:hover:not(:disabled) { background: #e9ebee; }
.status { min-height: 18px; margin: 6px 0 4px; color: #555; }
.hint { margin: 0; font-size: 11px; color: #999; }
.warn { margin: 4px 0 10px; padding: 8px 10px; border: 1px solid #f0c36d; border-radius: 6px; background: #fff8e6; color: #7a5200; }
.warn p { margin: 0 0 6px; }
.warn .warn-hint { margin: 6px 0 0; font-size: 11px; color: #8a6d3b; }
.warn-btn { margin: 0; background: #fff; border-color: #f0c36d; }
</style>
