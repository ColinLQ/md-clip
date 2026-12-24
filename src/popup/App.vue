<script setup lang="ts">
import { ref } from 'vue'
import { VIEWER_PATH, sendMessage } from '../shared/messages'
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

async function openEditor(): Promise<void> {
  await chrome.tabs.create({ url: chrome.runtime.getURL(VIEWER_PATH) })
  window.close()
}

async function togglePicker(): Promise<void> {
  busy.value = true
  const res = (await sendMessage('TOGGLE_PICKER')) as CopyResult
  status.value =
    res.ok && 'active' in res.data
      ? res.data.active
        ? '✓ 选取模式已开启：点击节点复制，Esc 退出'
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
    <button @click="openEditor">打开 Markdown 编辑器</button>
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
</style>
