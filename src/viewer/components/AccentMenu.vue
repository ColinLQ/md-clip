<script setup lang="ts">
// 主题色：预设色板 + 自定义取色 + 恢复默认（只在可换色的主题出现）
import DropdownMenu from './DropdownMenu.vue'

const props = defineProps<{ themeLabel: string; presets: string[]; value: string; customized: boolean }>()
const emit = defineEmits<{ change: [color: string | null] }>()
</script>

<template>
  <DropdownMenu class="accent-btn" label="" :title="`${props.themeLabel}主题的主题色`" width="232px">
    <template #label>
      <span class="swatch" :style="{ background: props.value }" aria-hidden="true" /><span class="label-long">主题色</span>
    </template>
    <div class="accent-menu">
      <div class="swatches" role="radiogroup" aria-label="预设主题色">
        <button
          v-for="(c, i) in props.presets"
          :key="c"
          class="swatch-btn"
          role="radio"
          :aria-checked="props.value === c"
          :aria-label="i === 0 ? `${c}（默认）` : c"
          :title="i === 0 ? '默认' : c"
          :style="{ '--c': c }"
          @click="emit('change', c)"
        />
      </div>
      <label class="custom-color">
        <input type="color" :value="props.value" @input="emit('change', ($event.target as HTMLInputElement).value)" />
        自定义颜色
      </label>
      <button class="reset" :disabled="!props.customized" @click="emit('change', null)">恢复默认</button>
    </div>
  </DropdownMenu>
</template>
