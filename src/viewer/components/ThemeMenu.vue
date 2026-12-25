<script setup lang="ts">
// 主题画廊：按分组展示每套主题的实时缩略图
import { ref } from 'vue'
import { THEMES, THEME_GROUPS } from '../themes'
import type { ThemeId } from '../themes'
import DropdownMenu from './DropdownMenu.vue'

const theme = defineModel<ThemeId>({ required: true })
const menu = ref<InstanceType<typeof DropdownMenu>>()

function pick(id: ThemeId): void {
  theme.value = id
  menu.value?.close()
}
</script>

<template>
  <DropdownMenu ref="menu" class="theme-btn" label="" title="预览主题（导出 PDF、图片时沿用）" align="right" width="min(720px, calc(100vw - 24px))">
    <template #label>
      <span class="label-long">主题：</span>{{ THEMES.find((t) => t.id === theme)?.label }}
    </template>
    <div class="theme-menu">
      <template v-for="group in THEME_GROUPS" :key="group">
        <h3>{{ group }}</h3>
        <div class="theme-grid" role="radiogroup" :aria-label="`${group}主题`">
          <button
            v-for="t in THEMES.filter((x) => x.group === group)"
            :key="t.id"
            class="theme-card"
            role="radio"
            :aria-checked="theme === t.id"
            @click="pick(t.id)"
          >
            <span class="theme-thumb theme-surface" :data-theme="t.id" aria-hidden="true">
              <span class="markdown-body">
                <h1>标题 Title</h1>
                <p>正文示例，<strong>重点</strong>与<a>链接</a>。</p>
                <section class="md-section">
                  <h2 data-num="1" data-num-pad="01">小节</h2>
                  <blockquote><p>引用一段话</p></blockquote>
                  <pre data-lang="js"><code><span class="hljs-keyword">const</span> a = <span class="hljs-number">1</span></code></pre>
                </section>
              </span>
            </span>
            <span class="meta">
              <span class="name">{{ t.label }}</span>
              <span class="desc">{{ t.desc }}</span>
            </span>
          </button>
        </div>
      </template>
    </div>
  </DropdownMenu>
</template>
