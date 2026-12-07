/// <reference types="vite/client" />

// CRXJS 动态脚本导入：import x from '...?script' → 构建后的 loader 文件名
declare module '*?script' {
  const fileName: string
  export default fileName
}

// turndown-plugin-gfm 无官方类型
declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown'
  export const gfm: (service: TurndownService) => void
  export const tables: (service: TurndownService) => void
  export const strikethrough: (service: TurndownService) => void
  export const taskListItems: (service: TurndownService) => void
}
