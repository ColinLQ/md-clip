# md-clip 设计文档

- 日期：2026-12-07
- 状态：已确认
- 类型：新项目

## 1. 概述

Chrome Manifest V3 浏览器插件，核心功能两个：

1. **一键复制正文**：智能识别网页正文区域（剔除导航、侧栏、广告等噪音），转换为 Markdown 并写入剪贴板。
2. **点选节点复制**：进入选取模式后，鼠标悬停高亮页面元素，点击任意 HTML 节点，将该节点转换为 Markdown 并复制。

技术栈沿用 op-capture 项目：Vue 3 + TypeScript + Vite + CRXJS（`@crxjs/vite-plugin`），Manifest V3，测试用 Vitest + jsdom。目标浏览器为 Chrome / Edge 等 Chromium 浏览器。

## 2. 项目结构

```
md-clip/
├── manifest.config.ts        # MV3 manifest（CRXJS 入口，含 commands 快捷键注册）
├── vite.config.ts            # Vite + CRXJS 配置
├── vitest.config.ts          # Vitest 配置（jsdom 环境）
├── tsconfig.json
├── package.json
├── public/icons/             # 插件图标（脚本生成占位图标）
├── scripts/generate-icons.mjs
├── src/
│   ├── background/
│   │   └── index.ts          # service worker：消息路由、快捷键命令分发
│   ├── content/
│   │   ├── index.ts          # content script 入口：消息监听、模式管理
│   │   ├── picker.ts         # 选取模式：hover 高亮 overlay、点击捕获、Esc 退出
│   │   ├── extractor.ts      # 正文提取：克隆 document → @mozilla/readability
│   │   ├── converter.ts      # Turndown(+GFM) 封装，DOM/HTML → Markdown 纯函数
│   │   └── toast.ts          # 复制成功/失败浮动提示
│   ├── popup/
│   │   ├── index.html
│   │   ├── App.vue           # 极简弹窗：「复制正文」「选择节点复制」两按钮
│   │   └── main.ts
│   └── shared/
│       └── messages.ts       # 消息协议类型（popup / background / content 三端共享）
└── tests/
    ├── converter.test.ts     # HTML → Markdown 转换规则测试
    └── extractor.test.ts     # 正文提取测试
```

## 3. 依赖

| 包 | 用途 |
|---|---|
| `vue` | popup UI |
| `@mozilla/readability` | 正文智能提取（Firefox 阅读模式同款算法） |
| `turndown` | HTML → Markdown 转换（事实标准，支持自定义规则） |
| `turndown-plugin-gfm` | GFM 扩展：表格、删除线、任务列表 |
| `@types/turndown` | Turndown 类型定义 |
| devDeps 与 op-capture 一致：vite、@crxjs/vite-plugin、vue-tsc、typescript、vitest、jsdom、@types/chrome 等 |

Readability 需要传入完整 `Document`，因此在 content script 中对 `document.cloneNode(true)` 后传入（注意 Readability 会 mutate 传入的 document，必须用克隆，避免破坏原页面与选取模式）。

## 3.1 Manifest 权限策略

- `permissions: ["activeTab", "scripting"]`，**不声明** `host_permissions`，安装时无「读取所有网站数据」警告
- content script **不**在 manifest 中声明（声明式注入需要广域 host 权限），改为 background **按需注入**：所有入口（popup 按钮、快捷键）都是用户主动触发，`activeTab` 足以覆盖
- 注入流程幂等：先 `chrome.tabs.sendMessage`，若报 "Receiving end does not exist"（未注入），则 `chrome.scripting.executeScript` 注入 content script 后重发消息
- `commands`：manifest 顶层 key（非 permission），注册 `copy-article` 快捷键

## 4. 消息协议（`src/shared/messages.ts`）

```ts
type ToContent =
  | { type: 'COPY_ARTICLE' }      // 提取正文 → 转 MD → 复制
  | { type: 'TOGGLE_PICKER' };    // 进入/退出选取模式

type FromContent =
  | { type: 'COPY_OK'; chars: number }
  | { type: 'COPY_FAIL'; reason: string };

// popup → background：用户点击按钮（popup 关闭后由 background 转发，避免消息端口随 popup 销毁）
// background → content：chrome.tabs.sendMessage(tabId, ToContent)
// 快捷键：background onCommand → 等价于 COPY_ARTICLE 流程
```

原则：popup 不直接与 content 通信，一律经 background 转发（popup 生命周期短，转发更可靠）；消息类型两端共享，新增消息只改 `messages.ts`。

## 5. 核心流程

### 5.1 复制正文

```
popup 点击「复制正文」或 Cmd/Ctrl+Shift+M
→ background 查询当前 active tab → sendMessage(COPY_ARTICLE)
→ content script:
   1. document.cloneNode(true) → new Readability(doc).parse()
   2. parse 返回 null（无正文）→ toast「无法提取正文」→ COPY_FAIL
   3. 成功 → article.content（Element，Readability 产出的正文容器）→ converter → Markdown
   4. 图片/链接 URL 相对路径 → 基于 location.href 转绝对路径（在 clone 的 DOM 上做）
   5. 写剪贴板 → toast「已复制 N 字」→ COPY_OK
```

### 5.2 点选节点复制

```
popup 点击「选择节点复制」→ background sendMessage(TOGGLE_PICKER)
→ content script 进入选取模式：
   - 创建单一 overlay div（position:fixed，pointer-events:none）
   - mousemove/mouseover：getBoundingClientRect 定位 overlay 到目标元素，描边高亮
   - 不修改页面元素自身的 class/style，避免污染
   - click（捕获阶段）：preventDefault/stopPropagation，取 event.target
   - 目标节点为 overlay 自身或 body/html 时忽略（防误选）
   - converter 过滤 script/style 等节点后转 MD → 复制 → toast → 退出模式
   - Esc：退出模式；再点插件图标（TOGGLE_PICKER）也可退出
```

### 5.3 快捷键

manifest `commands`：

```json
{
  "copy-article": {
    "suggested_key": { "default": "Ctrl+Shift+M", "mac": "Command+Shift+M" },
    "description": "复制正文为 Markdown"
  }
}
```

background `chrome.commands.onCommand` → 与 5.1 相同流程。

## 6. 转换规则

- Turndown + GFM 插件（表格 / 删除线 / 任务列表）
- `headingStyle: 'atx'`（`#` 风格标题）、`codeBlockStyle: 'fenced'`
- 图片 `src`、链接 `href`：相对路径统一转绝对 URL（converter 内做，测试可注入 base）
- converter 内置节点过滤：`script` / `style` / `noscript` / `iframe` 直接丢弃
- 转换核心是纯函数：`(root: Element | DocumentFragment, baseUrl: string) => string`，不依赖 chrome API，可直接单测

## 7. 剪贴板与错误处理

- 写剪贴板优先 `navigator.clipboard.writeText`（content script 运行于页面上下文，http 页面可能不可用）
- 失败降级：创建隐藏 `textarea` + `document.execCommand('copy')`
- 两级都失败 → toast「复制失败」+ COPY_FAIL
- content script 注入失败（chrome://、Web Store 等受限页）：background `chrome.tabs.sendMessage` 的 promise reject 捕获后，通过 `chrome.scripting.executeScript` 注入一段简易 toast 提示「此页面不支持」
- extractor：Readability `parse()` 返回 null → toast「无法提取正文」

## 8. 测试策略

**单元测试（Vitest + jsdom）：**

- `converter.test.ts`：标题(h1-h6)、段落、加粗/斜体、链接、图片(绝对/相对 URL)、有序/无序/嵌套列表、行内代码、代码块、表格、引用、hr、script/style 过滤
- `extractor.test.ts`：给定含导航/侧栏/广告噪音的完整 HTML 页面 → 断言提取出的正文只含文章内容；空页面 / 无正文页面 → 返回 null

**手动验证（chrome://extensions 加载 dist/）：**

- 真实页面正文复制效果（新闻页、文档页、GitHub 页）
- 选取模式：hover 高亮、点击复制、Esc 退出、iframe 内元素表现
- 快捷键、popup 按钮、toast 显示、受限页错误提示

## 9. 范围外（YAGNI，明确不做）

- 设置页 / 自定义转换规则
- 复制历史记录、批量复制
- HTML 原格式与 MD 双格式同时复制
- Firefox / Safari 适配
- 选取模式下多级扩展选择（如按住修饰键扩大选区）

## 变更记录

- 2026-12-07：popup 路径剪贴板写入改由 popup 执行——实测发现 popup 打开时页面 document 失焦，Clipboard API 与 execCommand 降级均被 Chromium 拒绝。COPY_ARTICLE 指令增加 `writeClipboard` 标志（快捷键路径仍由 content 写入）；TOGGLE_PICKER 响应改为 `{ active: boolean }` 以区分开启/退出；toast 增加 pointer-events:none。
