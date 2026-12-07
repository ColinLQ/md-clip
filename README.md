# md-clip

Chrome 浏览器插件——一键复制网页内容为 Markdown：智能提取正文（剔除导航/广告/侧栏），或点选任意 HTML 节点复制为 Markdown。技术栈：Vue 3 + TypeScript + Vite + CRXJS，Manifest V3，正文提取用 @mozilla/readability，转换用 Turndown + GFM。

## 开发

```bash
npm install
npm run dev        # Vite dev server + HMR，构建产物输出到 dist/
```

在 Chrome 打开 `chrome://extensions` → 开启「开发者模式」→「加载已解压的扩展程序」→ 选择本项目的 `dist/` 目录。之后改代码自动热更新（background 改动会触发扩展自动 reload）。

## 构建 / 测试

```bash
npm run build      # vue-tsc 类型检查 + vite 生产构建 → dist/
npm test           # Vitest 单元测试（converter / extractor）
```

## 使用

- 「复制正文」：popup 按钮或快捷键 `Cmd/Ctrl+Shift+M`——智能识别正文区域，转成 Markdown 复制，图片/链接转绝对 URL
- 「选择节点复制」：popup 按钮——进入选取模式，鼠标悬停高亮元素，点击即复制该节点为 Markdown；`Esc` 退出
- 复制结果有页面顶部 toast 提示；浏览器内置页（chrome:// 等）不支持时会有红色提示

## 结构

- `manifest.config.ts` — MV3 manifest（CRXJS 入口）；权限仅 `activeTab` + `scripting`，content script 按需注入，安装时无「读取所有网站数据」警告
- `src/popup/` — Popup Vue 应用（两个按钮）
- `src/background/` — MV3 service worker：指令转发、content script 按需注入、受限页提示
- `src/content/` — content script：正文提取（extractor）、HTML→MD 转换（converter，纯函数）、选取模式（picker）、剪贴板（clipboard）、toast
- `src/shared/messages.ts` — 三端共享消息协议
- `scripts/generate-icons.mjs` — 占位图标生成（`npm run icons`）
