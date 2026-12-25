<script setup lang="ts">
// 工具栏下拉菜单：Popover API + CSS 锚点定位（点外面或按 Esc 自动关闭）
import { computed, ref, useId } from 'vue'

// 有两个根元素（按钮 + 菜单），class 等属性手动放到按钮上
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ label: string; title?: string; disabled?: boolean; align?: 'left' | 'right'; width?: string }>(), {
  align: 'left',
  width: '240px',
})
const id = useId()
const anchor = computed(() => `--menu-${id}`)
const menu = ref<HTMLElement>()
const open = ref(false)

defineExpose({ close: () => menu.value?.hidePopover() })
</script>

<template>
  <button
    v-bind="$attrs"
    class="menu-btn"
    :popovertarget="`menu-${id}`"
    :title="props.title"
    :disabled="props.disabled"
    :aria-expanded="open"
    aria-haspopup="menu"
    :style="{ anchorName: anchor }"
  >
    <slot name="label">{{ props.label }}</slot>
    <span class="chev" aria-hidden="true">▾</span>
  </button>
  <div
    :id="`menu-${id}`"
    ref="menu"
    class="menu"
    :class="`align-${props.align}`"
    popover
    role="menu"
    :style="{ positionAnchor: anchor, width: props.width }"
    @toggle="open = ($event as ToggleEvent).newState === 'open'"
  >
    <slot />
  </div>
</template>
