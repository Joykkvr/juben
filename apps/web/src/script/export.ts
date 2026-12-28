import { paths } from '@juben/contract'
import { exportMarkdown, exportSegment } from '@juben/script'
import type { JSONContent, OutlineSegment } from '@juben/script'
import { toast } from 'sonner'
import { messageOf, request } from '@/lib/api.ts'
import { copyText, download } from '@/lib/files.ts'
import type { Opened } from './editor/editor.ts'

const contentOf = ({ editor }: Opened) => editor.editor.state.doc.toJSON() as JSONContent
const markdownFile = (text: string) => new Blob([text], { type: 'text/markdown' })

export function copy(text: string): void {
  if (copyText(text)) toast.success('已复制')
  else toast.error('复制失败，请用导出')
}

const wholeMarkdown = (opened: Opened): string => {
  const { title, defaultTarget } = opened.session.store.getState()
  return exportMarkdown({ title, defaultTarget, doc: contentOf(opened) })
}
export const copyWhole = (opened: Opened) => copy(wholeMarkdown(opened))
export const downloadWhole = (opened: Opened) =>
  download(`${opened.session.store.getState().title}.md`, markdownFile(wholeMarkdown(opened)))

const segmentMarkdown = (opened: Opened, id: string): string =>
  exportSegment(contentOf(opened), id, opened.session.store.getState().defaultTarget)
export const copySegment = (opened: Opened, id: string) => copy(segmentMarkdown(opened, id))
export const downloadSegment = (opened: Opened, { id, title }: OutlineSegment) =>
  download(`${opened.session.store.getState().title} ${title}.md`, markdownFile(segmentMarkdown(opened, id!)))

export async function downloadExcel({ session }: Opened, scriptId: string): Promise<void> {
  try {
    const response = await request(paths.excel(scriptId))
    download(`${session.store.getState().title}.xlsx`, await response.blob())
  } catch (error) {
    toast.error(messageOf(error))
  }
}
