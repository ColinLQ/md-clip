# md-clip

Chrome 浏览器插件，有两部分功能：

- **网页 → Markdown**：一键复制网页正文为 Markdown（智能剔除导航、广告、侧栏），也可以点选任意节点或右键复制选中内容；还能把整页剪藏到编辑器里继续整理。
- **本地 Markdown 阅读编辑器**：在浏览器里渲染本地 `.md` 文件，在线编辑并保存回原文件；可导出 PDF / Word / 图片 / HTML，或复制到公众号。

技术栈：Vue 3 + TypeScript + Vite + CRXJS，Manifest V3。正文提取用 @mozilla/readability，转换用 Turndown + GFM；编辑器用 CodeMirror 6，渲染用 marked + DOMPurify + highlight.js，公式用 KaTeX，图表用 Mermaid（都按需加载）。需要 Chrome 125 及以上版本。

## 开发

Node 与 pnpm 版本由 `.tool-versions` 规定（asdf / mise 自动切换）；`package.json` 的 `packageManager` 字段与之一致，供 corepack 使用。

```bash
asdf install       # 首次：安装 .tool-versions 中的 nodejs / pnpm
pnpm install
pnpm dev           # Vite dev server + HMR，构建产物输出到 dist/
```

在 Chrome 打开 `chrome://extensions` → 开启「开发者模式」→「加载已解压的扩展程序」→ 选择本项目的 `dist/` 目录。之后改代码会自动热更新（改了 background 会让扩展自动重载）。

## 构建 / 测试

```bash
pnpm build         # 类型检查 + 生产构建 → dist/
pnpm typecheck     # 只做类型检查（含 e2e 测试代码）
pnpm test          # Vitest 单元测试（转换、提取、渲染、Word 导出、消息协议）
pnpm test:e2e      # Playwright 端到端测试：加载 dist/ 里的扩展跑真实浏览器（先 pnpm build）
```

首次运行 e2e 前先装测试用的浏览器：`pnpm exec playwright install chromium`。GitHub Actions（`.github/workflows/ci.yml`）会在 push 到 master 和每个 PR 上跑类型检查、单元测试、构建和 e2e，并把构建好的扩展作为产物上传。

## 使用

### 网页 → Markdown

- **复制正文**：点 popup 按钮或按 `Cmd/Ctrl+Shift+M`。识别正文区域后转成 Markdown 复制，图片和链接都转成绝对地址。
- **选择节点复制**：点 popup 按钮进入选取模式，鼠标悬停会高亮元素并标出标签名和尺寸。`↑` 扩大到父元素，`↓` 缩回；点击或按 `Enter` 复制，`Esc` 退出。
- **右键菜单**：「复制选中内容为 Markdown」（选中文字后），「复制正文为 Markdown」，「剪藏此页到 Markdown 编辑器」。
- **剪藏到编辑器**：可以用 popup 按钮或右键菜单，也可以在 `chrome://extensions/shortcuts` 里给它设一个快捷键。正文会带上前置信息（标题、来源地址、剪藏时间），在编辑器新标签页打开，之后可以继续编辑、另存为 `.md` 或导出。
- 操作结果会在页面顶部用 toast 提示；浏览器内置页（chrome:// 等）不支持，会给出红色提示。

### 本地 Markdown 阅读 / 编辑 / 导出

- **首次使用**：`chrome://extensions` → md-clip「详细信息」→ 开启**允许访问文件网址**（否则扩展读不到 `file://`）。
- **打开**：
  - 把本地 `.md` 文件拖进 Chrome，或在地址栏输入 `file:///路径/xxx.md`，会自动切换为渲染视图。
  - 也可以在 popup 点「打开 Markdown 编辑器」，再用「文件 › 打开」或拖放文件。
  - 「文件 › 最近文件」可以快速重新打开。
- **编辑**：
  - 「预览 / 分栏 / 编辑」三种视图。分栏时两边按源码行对齐，双向同步滚动。
  - 「目录」显示标题大纲，点击跳转，滚动时高亮当前章节。可选三种方式：固定展开（占一栏）、收起（只留左侧细条，鼠标移上去浮出）、隐藏；`Ctrl/⌘ + \` 在固定和收起之间切换，选择会记住。
  - 快捷键：`Ctrl/⌘+B` / `I` 加粗、斜体，`Ctrl/⌘+F` 查找替换。
  - 状态栏显示字数、阅读时长、光标位置和保存状态。
- **支持的语法**：GFM（表格、任务列表、删除线），GitHub 提示块（`> [!NOTE]` 等），脚注，`$…$` / `$$…$$` 数学公式，` ```mermaid ` 图表，YAML 前置信息（显示为文章信息栏）。
- **图片**：
  - 相对路径的图片：用 `file://` 地址打开的文件会直接显示。用「打开」选择的文件需要按提示授权一次所在文件夹。
  - 在编辑区粘贴或拖入图片：图片会存到文档旁边的 `assets/` 文件夹，并自动插入链接。
- **保存**：
  - `Ctrl/⌘+S`。用「打开」或拖放进来的文件会直接写回原文件（首次会请求写权限）。
  - 从 `file://` 地址打开的文件只能「另存为」（选原路径即可覆盖）。
  - 有未保存的修改时，标题前会带 ●，关闭页面前会提醒。
  - 刷新页面会恢复文档、未保存的修改和视图模式。
- **外部修改**：文件在其他程序里被改动时，如果编辑器里没有未保存的修改，会自动载入新内容；如果有，会提示选择「载入外部版本」或「保留我的修改」。
- **主题**：13 套结构不同的预览主题（经典、学术、杂志、报刊、公众号、终端……），部分主题可以调主题色；导出时沿用当前主题。
- **导出**（「导出」菜单）：
  - **复制到公众号**：复制为带行内样式的富文本，可直接粘贴到公众号、知乎等编辑器。本地图片需要在编辑器里重新上传。
  - **复制图片 / 保存为 PNG**：把整篇文档生成一张长图。
  - **PDF**：打开打印对话框，目标选「另存为 PDF」。只输出渲染内容，默认文件名取自 Markdown 文件名。
  - **Word**：生成 `.docx`，保留标题、列表、表格、代码高亮、链接和图片。标题、表格、代码的配色跟随当前主题。
  - **HTML**：生成单个网页文件，内嵌当前主题的样式。

## 结构

- `manifest.config.ts`：MV3 manifest（CRXJS 入口）。网页功能只用 `activeTab` + `scripting` 在用户操作时按需注入，安装时没有「读取所有网站数据」的警告；本地 Markdown 功能另外用到 `storage` 和 `file:///*`（仅本地文件），右键菜单用到 `contextMenus`。
- `src/popup/`：Popup（Vue）。
- `src/background/`：MV3 service worker，负责指令转发、按需注入 content script、右键菜单、剪藏到编辑器、受限页提示。
- `src/viewer/`：Markdown 编辑器页面（Vue）。
  - 页面与组件：`App.vue`；`components/` 下有源码编辑器、下拉菜单、主题画廊、主题色、目录。
  - 渲染：`markdown.ts`，`hljs-languages.ts`（代码语言按需加载）。
  - 文件与存储：`file-io.ts`、`folders.ts`、`recent.ts`、`session.ts`、`idb.ts`。
  - 滚动同步：`scroll-sync.ts`。
  - 导出：`export-*.ts`，`theme-palette.ts`。
  - 主题：`themes/`。
- `src/local-md/`：声明式 content script，只在 `file://` 的 `.md` 页面运行，把原文交给编辑器。
- `src/content/`：content script，包括正文提取（extractor）、HTML→MD 转换（converter，纯函数）、选取模式（picker）、剪贴板（clipboard）、toast。
- `src/shared/messages.ts`：各部分共享的消息协议。
- `tests/e2e/`：Playwright 端到端测试和测试用的文件。
- `public/icons/`：工具栏图标（16/48/128）。
