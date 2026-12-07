import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json' with { type: 'json' }

export default defineManifest({
  manifest_version: 3,
  name: 'md-clip',
  version: pkg.version,
  description: '一键复制网页内容为 Markdown：智能提取正文，或点选任意节点',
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
  // 无 host_permissions、无声明式 content_scripts：用户触发时经 activeTab 按需注入
  permissions: ['activeTab', 'scripting'],
  commands: {
    'copy-article': {
      suggested_key: { default: 'Ctrl+Shift+M', mac: 'Command+Shift+M' },
      description: '复制正文为 Markdown',
    },
  },
})
