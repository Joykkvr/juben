import { FIELD_KINDS } from '@juben/script'
import type { FieldKind } from '@juben/script'

/** 每一列文字最窄多少像素（列名要写得下），窗口有富余时按几份分。 */
const WIDTHS: Record<FieldKind, readonly [least: number, share: number]> = {
  visual: [180, 4],
  camera: [88, 2],
  angle: [76, 1.5],
  look: [114, 2],
  sound: [88, 2],
  dialogue: [88, 2],
  note: [68, 1.5],
}
/** 勾选、镜号、参考图、景别、时长、评论、更多，这几列的宽度不变。 */
const FIXED = 400

/** 分镜表的列宽。表头和每一行都用它，所以对得齐。 */
export const columnsOf = (kinds: readonly FieldKind[]): string =>
  [
    '[pick] 56px [no] 40px [image] 64px [size] 84px [seconds] 84px',
    ...kinds.map((kind) => `[${kind}] minmax(${WIDTHS[kind][0]}px, ${WIDTHS[kind][1]}fr)`),
    '[comment] 36px [more] 36px',
  ].join(' ')

/** 整张表最窄多宽。窗口比这还窄就横着滚，不再往下挤。 */
export const tableWidth = (kinds: readonly FieldKind[]): string =>
  `${kinds.reduce((sum, kind) => sum + WIDTHS[kind][0], FIXED)}px`

/** 哪几列文字要显示。没有手动开关过时，对白列有内容才显示，其他列都显示。 */
export const visibleKinds = (choices: Partial<Record<FieldKind, boolean>>, hasDialogue: boolean): FieldKind[] =>
  FIELD_KINDS.filter((kind) => choices[kind] ?? (kind !== 'dialogue' || hasDialogue))
