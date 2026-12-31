import { FIELD_KINDS, formatTotal, KIND_LABELS, POST_TITLE } from '@juben/script'
import type { FieldKind, Outline, OutlineSegment } from '@juben/script'

const HEADER = ['镜号', '景别', '时长（秒）', ...FIELD_KINDS.map((kind) => KIND_LABELS[kind])]
const TEXT_WIDTHS: Record<FieldKind, number> = {
  visual: 60,
  camera: 36,
  angle: 18,
  look: 36,
  sound: 36,
  dialogue: 30,
  note: 30,
}
const WIDTHS = [8, 10, 12, ...FIELD_KINDS.map((kind) => TEXT_WIDTHS[kind])]

/** 「A · 出门    合计 13.5 / 15.0 秒，1 镜没填时长」 */
function headline({ title, totalTenths, targetTenths, missing }: OutlineSegment): string {
  const note = missing > 0 ? `，${missing} 镜没填时长` : ''
  return `${title}    合计 ${formatTotal(totalTenths)} / ${formatTotal(targetTenths)} 秒${note}`
}

/** 不能含这些符号，不能超过 31 个字，不能和发布文案那张重名。History 是 Excel 留着自己用的。 */
function sheetName(title: string): string {
  const name = title
    .replace(/[\\/?*[\]:']/g, ' ')
    .slice(0, 31)
    .trim()
  return ['', 'history', POST_TITLE].includes(name.toLowerCase()) ? '分镜表' : name
}

/** 分镜表：一镜一行，每格一行标题带合计。有发布文案时再加一张表，一段一行。 */
export async function buildWorkbook(title: string, outline: Outline, post: string[]): Promise<Uint8Array> {
  // 这个组件比较大，用到时再加载，不拖慢启动。
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(sheetName(title), { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = WIDTHS.map((width) => ({ width }))
  sheet.addRow(HEADER).font = { bold: true }

  for (const segment of outline.segments) {
    const row = sheet.addRow([headline(segment)])
    sheet.mergeCells(row.number, 1, row.number, HEADER.length)
    row.font = { bold: true }
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } }
    for (const shot of segment.shots) {
      sheet.addRow([
        shot.no,
        shot.size ?? '',
        shot.seconds ?? '',
        ...FIELD_KINDS.map((kind) => shot.texts[kind].join('\n')),
      ])
    }
  }
  if (post.some(Boolean)) {
    const words = workbook.addWorksheet(POST_TITLE)
    words.columns = [{ width: 80 }]
    words.addRows(post.map((line) => [line]))
  }
  workbook.eachSheet((one) =>
    one.eachRow((row) => {
      row.alignment = { vertical: 'top', wrapText: true }
    }),
  )
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}
