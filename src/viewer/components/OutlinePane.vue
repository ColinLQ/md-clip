<script setup lang="ts">
// 目录：按标题层级缩进，点击跳转，滚动时高亮当前所在章节
import { nextTick, ref, watch } from 'vue'

export type OutlineItem = { level: number; text: string; line: number; index: number }
/** pinned：固定展开，占一栏；peek：收起成左侧细条，鼠标移上去临时展开；off：不显示 */
export type OutlineMode = 'pinned' | 'peek' | 'off'

const props = defineProps<{ items: OutlineItem[]; active: number; mode: Exclude<OutlineMode, 'off'> }>()
const emit = defineEmits<{ jump: [item: OutlineItem]; mode: [mode: OutlineMode] }>()
const list = ref<HTMLElement>()

// 当前章节保持在目录可视范围内
watch(
  () => props.active,
  async () => {
    await nextTick()
    list.value?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  },
)
</script>

<template>
  <nav class="outline" aria-label="目录">
    <header class="outline-head">
      <h2>目录</h2>
      <button
        v-if="props.mode === 'pinned'"
        class="icon-btn"
        title="收起目录（鼠标移到左侧边缘时展开）"
        aria-label="收起目录"
        @click="emit('mode', 'peek')"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>
      </button>
      <button v-else class="icon-btn" title="固定展开目录" aria-label="固定展开目录" @click="emit('mode', 'pinned')">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4M8 9v4.5" /></svg>
      </button>
      <button class="icon-btn" title="隐藏目录" aria-label="隐藏目录" @click="emit('mode', 'off')">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg>
      </button>
    </header>
    <p v-if="!props.items.length" class="empty">文档里还没有标题</p>
    <ol ref="list">
      <li v-for="item in props.items" :key="item.index" :data-level="item.level" :style="{ '--level': item.level }">
        <button :aria-current="item.index === props.active" :title="item.text" @click="emit('jump', item)">{{ item.text }}</button>
      </li>
    </ol>
  </nav>
</template>
