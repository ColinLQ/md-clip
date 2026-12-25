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

// File System Access API：TS 自带 DOM 类型尚未收录的部分（Chrome 已支持）
type MdFilePickerType = { description?: string; accept: Record<string, string[]> }
type MdPickerStart = FileSystemHandle | 'desktop' | 'documents' | 'downloads' | 'pictures'
interface Window {
  showOpenFilePicker(options?: {
    types?: MdFilePickerType[]
    multiple?: boolean
    id?: string
    startIn?: MdPickerStart
  }): Promise<FileSystemFileHandle[]>
  showSaveFilePicker(options?: {
    suggestedName?: string
    types?: MdFilePickerType[]
    id?: string
    startIn?: MdPickerStart
  }): Promise<FileSystemFileHandle>
  showDirectoryPicker(options?: { id?: string; mode?: 'read' | 'readwrite'; startIn?: MdPickerStart }): Promise<FileSystemDirectoryHandle>
}
interface FileSystemHandle {
  queryPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
}
interface DataTransferItem {
  getAsFileSystemHandle?(): Promise<FileSystemHandle | null>
}
