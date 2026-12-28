import { FIELD_KINDS, formatTotal, KIND_LABELS } from '@juben/script'
import type { Outline, OutlineSegment } from '@juben/script'

const HEADER = ['镜号', '景别', '时长（秒）', ...FIELD_KINDS.map((kind) => KIND_LABELS[kind])]
const WIDTHS = [8, 10, 12, 60, 36, 36, 30, 30]

/** 「A · 出门    合计 13.5 / 15.0 秒，1 镜没填时长」 */
function headline({ title, totalTenths, targetTenths, missing }: OutlineSegment): string {
  const note = missing > 0 ? `，${missing} 镜没填时长` : ''
  return `${title}    合计 ${formatTotal(totalTenths)} / ${formatTotal(targetTenths)} 秒${note}`
}

/** 分镜表：一镜一行，每格一行标题带合计。 */
export async function buildWorkbook(title: string, outline: Outline): Promise<Uint8Array> {
  // 这个组件比较大，用到时再加载，不拖慢启动。
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  // 工作表名不能含这些符号，也不能超过 31 个字。
  const sheet = workbook.addWorksheet(
    title
      .replace(/[\\/?*[\]:']/g, ' ')
      .slice(0, 31)
      .trim() || '分镜表',
    {
      views: [{ state: 'frozen', ySplit: 1 }],
    },
  )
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
  sheet.eachRow((row) => {
    row.alignment = { vertical: 'top', wrapText: true }
  })
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}
