import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json' with { type: 'json' }

export default defineManifest({
  manifest_version: 3,
  name: 'md-clip',
  version: pkg.version,
  description: '一键复制网页内容为 Markdown；在浏览器中打开、编辑本地 Markdown 文件并导出 PDF / Word',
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
  // 复制功能：无网页 host 权限，用户触发时经 activeTab 按需注入。
  // 本地 Markdown：仅对 file:// 的 .md 文件声明 content script（需用户在扩展详情页开启「允许访问文件网址」）。
  permissions: ['activeTab', 'scripting', 'storage'],
  host_permissions: ['file:///*'],
  content_scripts: [
    {
      matches: ['file:///*.md', 'file:///*.MD', 'file:///*.markdown', 'file:///*.mdown', 'file:///*.mkd'],
      js: ['src/local-md/index.ts'],
      run_at: 'document_idle',
    },
  ],
  commands: {
    'copy-article': {
      suggested_key: { default: 'Ctrl+Shift+M', mac: 'Command+Shift+M' },
      description: '复制正文为 Markdown',
    },
  },
})
