import { FIELD_KINDS, KIND_LABELS } from '@juben/script'
import type { FieldKind } from '@juben/script'
import { columnsOf, tableWidth } from './editor/columns.ts'

const HEADS = [
  ['no', '镜'],
  ['image', '参考图'],
  ['size', '景别'],
  ['seconds', '时长'],
] as const

/** 分镜表的表头。 */
export function TableHead({ kinds }: { kinds: readonly FieldKind[] }) {
  const heads = [
    ...HEADS,
    ...FIELD_KINDS.filter((kind) => kinds.includes(kind)).map((kind) => [kind, KIND_LABELS[kind]] as const),
  ]
  return (
    <div
      className="sticky top-0 z-10 grid h-9 items-center border-b bg-panel text-[13px] text-muted-foreground"
      style={{ gridTemplateColumns: columnsOf(kinds), minWidth: tableWidth(kinds) }}
    >
      {heads.map(([column, label]) => (
        <span
          key={column}
          style={{ gridColumn: column }}
          className={column === 'no' || column === 'image' ? 'text-center' : 'px-2.5'}
        >
          {label}
        </span>
      ))}
    </div>
  )
}
