import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json' with { type: 'json' }
import { LOCAL_MD_MATCHES } from './src/shared/messages.ts'

export default defineManifest({
  manifest_version: 3,
  name: 'md-clip',
  version: pkg.version,
  // 编辑器页面用到 CSS 锚点定位（125+）、相对颜色语法（119+）、Popover（114+）
  minimum_chrome_version: '125',
  description: '一键复制网页为 Markdown、剪藏到编辑器；打开、编辑本地 Markdown，导出 PDF / Word / 图片，复制到公众号',
  icons: {
    16: 'public/icons/16.png',
    48: 'public/icons/48.png',
    128: 'public/icons/128.png',
  },
  action: {
    default_icon: {
      16: 'public/icons/16.png',
      48: 'public/icons/48.png',
    },
    default_popup: 'src/popup/index.html',
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  // 复制功能：无网页 host 权限，用户触发（弹窗、快捷键、右键菜单）时经 activeTab 按需注入。
  // 本地 Markdown：仅对 file:// 的 .md 文件声明 content script（需用户在扩展详情页开启「允许访问文件网址」）。
  permissions: ['activeTab', 'scripting', 'storage', 'contextMenus'],
  host_permissions: ['file:///*'],
  content_scripts: [
    {
      matches: LOCAL_MD_MATCHES,
      js: ['src/local-md/index.ts'],
      run_at: 'document_idle',
    },
  ],
  commands: {
    'copy-article': {
      suggested_key: { default: 'Ctrl+Shift+M', mac: 'Command+Shift+M' },
      description: '复制正文为 Markdown',
    },
    // 不预设按键，用户可在 chrome://extensions/shortcuts 自行设置
    'clip-to-editor': { description: '剪藏当前页到 Markdown 编辑器' },
  },
})
