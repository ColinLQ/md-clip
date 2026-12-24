// 预览主题清单（样式见 themes.css），swatch 用于选择器里的色块示意
export type ThemeId = 'classic' | 'elegant' | 'minimal' | 'ocean' | 'sunset' | 'bamboo' | 'night'

export const THEMES: { id: ThemeId; label: string; swatch: string }[] = [
  { id: 'classic', label: '经典', swatch: '#0969da' },
  { id: 'elegant', label: '雅致', swatch: '#a23b2c' },
  { id: 'minimal', label: '简约', swatch: '#37352f' },
  { id: 'ocean', label: '墨蓝', swatch: '#2563eb' },
  { id: 'sunset', label: '暖阳', swatch: '#ea580c' },
  { id: 'bamboo', label: '青竹', swatch: '#2f855a' },
  { id: 'night', label: '夜间', swatch: '#161b22' },
]

const STORAGE_KEY = 'md-clip:preview-theme'

export function loadTheme(): ThemeId {
  const saved = localStorage.getItem(STORAGE_KEY)
  return THEMES.some((t) => t.id === saved) ? (saved as ThemeId) : 'classic'
}

export function saveTheme(id: ThemeId): void {
  localStorage.setItem(STORAGE_KEY, id)
}
