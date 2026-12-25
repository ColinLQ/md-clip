// 预览主题清单（样式见同目录各 .css，基础骨架在 base.css）
export type ThemeId =
  | 'classic'
  | 'minimal'
  | 'docs'
  | 'academic'
  | 'newsprint'
  | 'magazine'
  | 'wechat'
  | 'elegant'
  | 'notebook'
  | 'cards'
  | 'terminal'
  | 'night'
  | 'neon'

export type ThemeInfo = {
  id: ThemeId
  label: string
  desc: string
  group: '文档' | '阅读' | '创意' | '深色'
  /** 深色主题：编辑区、工具栏一起变暗 */
  dark?: boolean
  /** 可换主题色：预设色板，第一个是默认色（对应主题 CSS 里的 --md-accent） */
  accents?: string[]
}

export const THEMES: ThemeInfo[] = [
  { id: 'classic', label: '经典', desc: 'GitHub 风格，清晰通用', group: '文档' },
  { id: 'minimal', label: '简约', desc: '大标题、大留白，类 Notion', group: '文档' },
  { id: 'docs', label: '文档', desc: '技术文档站，语言标签、提示块', group: '文档', accents: ['#5468ff', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'] },
  { id: 'academic', label: '学术', desc: '论文排版：章节编号、三线表', group: '文档' },
  { id: 'magazine', label: '杂志', desc: '长文阅读：大字衬线、描边序号', group: '阅读', accents: ['#a07a3c', '#b23a48', '#2a6f97', '#3d7a5a', '#6d4c9f', '#222222'] },
  { id: 'newsprint', label: '报刊', desc: '旧报纸：双线报头、首字下沉、分栏', group: '阅读' },
  { id: 'elegant', label: '雅致', desc: '中式书卷：宣纸、宋体、朱砂', group: '阅读' },
  { id: 'wechat', label: '公众号', desc: '手机文章：色块标题、Mac 代码窗', group: '创意', accents: ['#e5557f', '#07c160', '#1e80ff', '#fa7d3c', '#8e5cf6', '#0bb5b5'] },
  { id: 'notebook', label: '手账', desc: '横线信纸、荧光笔、便利贴', group: '创意', accents: ['#e58ba1', '#7cc4e8', '#8fd18f', '#f5a65b', '#b79ce0'] },
  { id: 'cards', label: '卡片', desc: '渐变背景，每节一张毛玻璃卡片', group: '创意', accents: ['#6366f1', '#0ea5e9', '#10b981', '#f97316', '#e11d48'] },
  { id: 'night', label: '夜间', desc: 'GitHub 深色', group: '深色', dark: true },
  { id: 'terminal', label: '终端', desc: '复古终端窗口，等宽字体', group: '深色', dark: true, accents: ['#39ff88', '#ffb000', '#3ad7ff', '#ff6ac1', '#e6e6e6'] },
  { id: 'neon', label: '霓虹', desc: '赛博朋克，渐变发光标题', group: '深色', dark: true },
]

export const THEME_GROUPS = ['文档', '阅读', '创意', '深色'] as const

const STORAGE_KEY = 'md-clip:preview-theme'

export function loadTheme(): ThemeId {
  const saved = localStorage.getItem(STORAGE_KEY)
  return THEMES.some((t) => t.id === saved) ? (saved as ThemeId) : 'classic'
}

export function saveTheme(id: ThemeId): void {
  localStorage.setItem(STORAGE_KEY, id)
}

const ACCENT_KEY = 'md-clip:theme-accents'
const HEX = /^#[0-9a-f]{6}$/i

/** 每个主题各自记住的主题色（未设置即用默认色） */
export function loadAccents(): Partial<Record<ThemeId, string>> {
  try {
    const raw = JSON.parse(localStorage.getItem(ACCENT_KEY) ?? '{}') as Record<string, unknown>
    return Object.fromEntries(
      Object.entries(raw).filter(
        ([id, c]) => typeof c === 'string' && HEX.test(c) && THEMES.some((t) => t.id === id && t.accents),
      ),
    ) as Partial<Record<ThemeId, string>>
  } catch {
    return {}
  }
}

export function saveAccents(map: Partial<Record<ThemeId, string>>): void {
  localStorage.setItem(ACCENT_KEY, JSON.stringify(map))
}
