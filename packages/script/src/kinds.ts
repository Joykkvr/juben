/** 镜里一段文字的类型，顺序就是分镜表的列顺序。 */
export const FIELD_KINDS = ['visual', 'camera', 'angle', 'look', 'sound', 'dialogue', 'note'] as const
export type FieldKind = (typeof FIELD_KINDS)[number]

export const KIND_LABELS: Record<FieldKind, string> = {
  visual: '画面',
  camera: '镜头',
  angle: '镜头角度',
  look: '光影/滤镜/风格',
  sound: '音效',
  dialogue: '对白',
  note: '备注',
}

/** 写在一行开头能认出来的叫法：每一列的名字，再加几个短的，长的列名不用写全。 */
export const KIND_NAMES: Readonly<Record<string, FieldKind>> = {
  ...Object.fromEntries(FIELD_KINDS.map((kind) => [KIND_LABELS[kind], kind])),
  角度: 'angle',
  光影: 'look',
  滤镜: 'look',
  风格: 'look',
}

/** 新建一镜时默认带的几段空文字。 */
export const DEFAULT_KINDS: readonly FieldKind[] = ['visual', 'camera', 'sound']

/** 不认识的类型按备注显示，这样旧页面遇到新类型也不会丢内容。 */
export function toKind(value: unknown): FieldKind {
  return FIELD_KINDS.includes(value as FieldKind) ? (value as FieldKind) : 'note'
}

/** 从远到近排列，也是下拉框里的顺序。 */
export const SHOT_SIZES = ['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写'] as const
export type ShotSize = (typeof SHOT_SIZES)[number]

export function toSize(value: unknown): ShotSize | null {
  return SHOT_SIZES.includes(value as ShotSize) ? (value as ShotSize) : null
}

// 长词放前面，否则「大特写」会先被「特写」匹配走。
const SIZE_WORDS = /大远景|大特写|中近景|远景|全景|中景|近景|特写/g

function sizesIn(text: string): ShotSize[] {
  return [...new Set(text.match(SIZE_WORDS) ?? [])] as ShotSize[]
}

/**
 * 从文字里认景别：先看画面第一句，没有再看「镜头」那一行。
 * 找不到或不唯一就返回 null，留给人来选。
 */
export function detectSize(visual: string, camera: string): ShotSize | null {
  const firstSentence = visual.split(/[。！？!?\n]/, 1)[0] ?? ''
  const inVisual = sizesIn(firstSentence)
  const found = inVisual.length > 0 ? inVisual : sizesIn(camera)
  return found.length === 1 ? found[0]! : null
}
