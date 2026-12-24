# md-clip

Chrome 浏览器插件——一键复制网页内容为 Markdown：智能提取正文（剔除导航/广告/侧栏），或点选任意 HTML 节点复制为 Markdown；同时是本地 Markdown 阅读编辑器：在浏览器中渲染本地 `.md`、在线编辑保存、导出 PDF / Word。技术栈：Vue 3 + TypeScript + Vite + CRXJS，Manifest V3，正文提取用 @mozilla/readability，转换用 Turndown + GFM。

## 开发

Node 与 pnpm 版本由 `.tool-versions` 规定（asdf / mise 自动切换）；`package.json` 的 `packageManager` 字段与之一致，供 corepack 使用。

```bash
asdf install       # 首次：安装 .tool-versions 中的 nodejs / pnpm
pnpm install
pnpm dev        # Vite dev server + HMR，构建产物输出到 dist/
```

在 Chrome 打开 `chrome://extensions` → 开启「开发者模式」→「加载已解压的扩展程序」→ 选择本项目的 `dist/` 目录。之后改代码自动热更新（background 改动会触发扩展自动 reload）。

## 构建 / 测试

```bash
pnpm build         # vue-tsc 类型检查 + vite 生产构建 → dist/
pnpm test          # Vitest 单元测试（converter / extractor）
```

## 使用

- 「复制正文」：popup 按钮或快捷键 `Cmd/Ctrl+Shift+M`——智能识别正文区域，转成 Markdown 复制，图片/链接转绝对 URL
- 「选择节点复制」：popup 按钮——进入选取模式，鼠标悬停高亮元素，点击即复制该节点为 Markdown；`Esc` 退出
- 复制结果有页面顶部 toast 提示；浏览器内置页（chrome:// 等）不支持时会有红色提示

### 本地 Markdown 阅读 / 编辑 / 导出

- **首次使用**：`chrome://extensions` → md-clip「详细信息」→ 开启 **允许访问文件网址**（否则扩展读不到 `file://`）
- **打开**：把本地 `.md` 文件拖进 Chrome（或地址栏输入 `file:///路径/xxx.md`），自动切换为渲染视图；也可以在 popup 点「打开 Markdown 编辑器」，再用「打开」按钮或拖放文件
- **编辑**：「预览 / 分栏 / 编辑」三种视图，分栏时左侧编辑、右侧实时预览、滚动同步；`Ctrl/⌘+B`、`Ctrl/⌘+I` 加粗斜体，`Tab` 缩进
- **保存**：`Ctrl/⌘+S`。通过「打开」或拖放进编辑器的文件会直接写回原文件（首次会请求写权限）；从 `file://` 地址打开的文件只能「另存为」（选择原路径即可覆盖）。有未保存修改时标题带 ● 并在关闭前提醒
- **导出 PDF**：打开打印对话框，目标选「另存为 PDF」；只输出渲染内容，默认文件名取自 Markdown 文件名
- **导出 Word**：生成 `.docx`，保留标题、列表、表格、代码高亮颜色、链接和图片（本地相对路径图片与可访问的网络图片会嵌入）

## 结构

- `manifest.config.ts` — MV3 manifest（CRXJS 入口）；网页复制功能仅用 `activeTab` + `scripting` 按需注入，安装时无「读取所有网站数据」警告；本地 Markdown 功能额外用 `storage` 和 `file:///*`（仅本地文件）
- `src/popup/` — Popup Vue 应用（两个按钮）
- `src/background/` — MV3 service worker：指令转发、content script 按需注入、受限页提示
- `src/viewer/` — Markdown 编辑器页面（Vue）：渲染（marked + DOMPurify + highlight.js）、文件读写（File System Access API）、Word 导出（docx，按需加载）
- `src/local-md/` — 声明式 content script，只在 `file://` 的 `.md` 页面运行，把原文交给编辑器
- `src/content/` — content script：正文提取（extractor）、HTML→MD 转换（converter，纯函数）、选取模式（picker）、剪贴板（clipboard）、toast
- `src/shared/messages.ts` — 三端共享消息协议
- `public/icons/` — 工具栏图标（16/48/128，源稿见 `design-demos/`）
