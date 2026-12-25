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
}

export const THEMES: ThemeInfo[] = [
  { id: 'classic', label: '经典', desc: 'GitHub 风格，清晰通用', group: '文档' },
  { id: 'minimal', label: '简约', desc: '大标题、大留白，类 Notion', group: '文档' },
  { id: 'docs', label: '文档', desc: '技术文档站，语言标签、提示块', group: '文档' },
  { id: 'academic', label: '学术', desc: '论文排版：章节编号、三线表', group: '文档' },
  { id: 'magazine', label: '杂志', desc: '长文阅读：大字衬线、描边序号', group: '阅读' },
  { id: 'newsprint', label: '报刊', desc: '旧报纸：双线报头、首字下沉、分栏', group: '阅读' },
  { id: 'elegant', label: '雅致', desc: '中式书卷：宣纸、宋体、朱砂', group: '阅读' },
  { id: 'wechat', label: '公众号', desc: '手机文章：色块标题、Mac 代码窗', group: '创意' },
  { id: 'notebook', label: '手账', desc: '横线信纸、荧光笔、便利贴', group: '创意' },
  { id: 'cards', label: '卡片', desc: '渐变背景，每节一张毛玻璃卡片', group: '创意' },
  { id: 'night', label: '夜间', desc: 'GitHub 深色', group: '深色', dark: true },
  { id: 'terminal', label: '终端', desc: '荧光绿终端窗口，等宽字体', group: '深色', dark: true },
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
