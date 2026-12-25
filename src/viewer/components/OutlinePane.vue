<script setup lang="ts">
// 目录：按标题层级缩进，点击跳转，滚动时高亮当前所在章节
import { nextTick, ref, watch } from 'vue'

export type OutlineItem = { level: number; text: string; line: number; index: number }
const props = defineProps<{ items: OutlineItem[]; active: number }>()
const emit = defineEmits<{ jump: [item: OutlineItem] }>()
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
    <h2>目录</h2>
    <p v-if="!props.items.length" class="empty">文档里还没有标题</p>
    <ol ref="list">
      <li v-for="item in props.items" :key="item.index" :data-level="item.level" :style="{ '--level': item.level }">
        <button :aria-current="item.index === props.active" :title="item.text" @click="emit('jump', item)">{{ item.text }}</button>
      </li>
    </ol>
  </nav>
</template>
