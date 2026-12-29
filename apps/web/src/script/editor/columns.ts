import { FIELD_KINDS } from '@juben/script'
import type { FieldKind } from '@juben/script'

const WIDTHS: Record<FieldKind, string> = {
  visual: 'minmax(0, 4fr)',
  camera: 'minmax(0, 2fr)',
  sound: 'minmax(0, 2fr)',
  dialogue: 'minmax(0, 2fr)',
  note: 'minmax(0, 1.5fr)',
}

/** 分镜表的列宽。表头和每一行都用它，所以对得齐。 */
export const columnsOf = (kinds: readonly FieldKind[]): string =>
  [
    '[pick] 56px [no] 40px [image] 64px [size] 84px [seconds] 84px',
    ...kinds.map((kind) => `[${kind}] ${WIDTHS[kind]}`),
    '[comment] 36px [more] 36px',
  ].join(' ')

/** 哪几列文字要显示。没有手动开关过时，对白列有内容才显示，其他列都显示。 */
export const visibleKinds = (choices: Partial<Record<FieldKind, boolean>>, hasDialogue: boolean): FieldKind[] =>
  FIELD_KINDS.filter((kind) => choices[kind] ?? (kind !== 'dialogue' || hasDialogue))
