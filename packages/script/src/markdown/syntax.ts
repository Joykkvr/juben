import { FIELD_KINDS, KIND_LABELS, SHOT_SIZES } from '../kinds.ts'
import type { FieldKind, ShotSize } from '../kinds.ts'
import { parseSeconds } from '../seconds.ts'

/** 「纯剧本」格式里各种行的写法，导入和导出都从这里取，保证两边一致。 */

const LABELS = Object.fromEntries(
  FIELD_KINDS.filter((kind) => kind !== 'visual').map((kind) => [KIND_LABELS[kind], kind]),
) as Record<string, FieldKind>
const LABEL = Object.keys(LABELS).join('|')
const FIELD_LINE = new RegExp(`^(${LABEL})[：:]\\s*(.*)$`)
const BOLD_LABEL_LINE = new RegExp(`^\\*\\*(${LABEL})(?:\\*\\*[：:]|[：:]\\*\\*)\\s*(.*)$`)
const BOLD_LINE = new RegExp(`^\\*\\*(${LABEL})[：:]\\s*(.*)$`)

/**
 * 「镜头：低角度」→ camera。不带前缀的返回 null，由调用方当作画面。
 * 也认「**镜头：**低角度」和整行加粗的「**镜头：低角度**」。
 */
export function matchFieldLine(line: string): { kind: FieldKind; text: string } | null {
  const match = FIELD_LINE.exec(line) ?? BOLD_LABEL_LINE.exec(line)
  if (match) return { kind: LABELS[match[1]!]!, text: match[2]! }
  const bold = BOLD_LINE.exec(line)
  return bold ? { kind: LABELS[bold[1]!]!, text: `**${bold[2]!}` } : null
}

const TIME = '未定|\\d+(?:\\.\\d+)?\\s*(?:s|S|秒)'
const SIZE = `(?:\\s*[·・,，]\\s*(${[...SHOT_SIZES, '无'].sort((a, b) => b.length - a.length).join('|')}))?`
const INNER = `(\\d+)\\s*[（(]\\s*(${TIME})${SIZE}\\s*[）)]`
const BOLD_MARKER = new RegExp(`^\\*\\*\\s*${INNER}\\s*\\*\\*\\s*(.*)$`)
const PLAIN_MARKER = new RegExp(`^${INNER}\\s*$`)

export interface ShotMarker {
  seconds: number | null
  /** undefined 表示标记里没写景别，要从文字里认；null 表示写明了「无」。 */
  size: ShotSize | null | undefined
  /** 和标记写在同一行的内容。 */
  rest: string
}

/** 「**2（3.5s · 特写）**」。没加粗的写法必须独占一行，免得误伤「3（2s）后」这类句子。 */
export function matchShotMarker(line: string): ShotMarker | null {
  const match = BOLD_MARKER.exec(line) ?? PLAIN_MARKER.exec(line)
  if (!match) return null
  const size = match[3]
  return {
    seconds: match[2] === '未定' ? null : parseSeconds(match[2]!),
    size: size === undefined ? undefined : size === '无' ? null : (size as ShotSize),
    rest: match[4] ?? '',
  }
}

export function matchHeading(line: string): { level: number; text: string } | null {
  const match = /^(#{1,6})(?:\s+(.*?))?\s*$/.exec(line)
  return match ? { level: match[1]!.length, text: match[2] ?? '' } : null
}

export const isRule = (line: string): boolean => /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)

/** 「A · 白天 · 晴」这种写法的标题一定是格。 */
export const hasLetterPrefix = (title: string): boolean => /^[A-Z]\s*[·・]/.test(title)

export function matchTargetLine(line: string, label: '目标时长' | '默认目标时长'): number | null {
  const match = new RegExp(`^${label}[：:]\\s*(.+)$`).exec(line.trim())
  return match ? parseSeconds(match[1]!) : null
}

/** 规格行里的「每格 15s」。 */
export function matchDefaultTarget(text: string): number | null {
  const match = /每格\s*(\d+(?:\.\d+)?)\s*(?:s|秒)/i.exec(text)
  return match ? parseSeconds(match[1]!) : null
}

/** 代码块的起止行，块里的内容不能当成标题或镜头标记。 */
export function matchFence(line: string): string | null {
  return /^(`{3,}|~{3,})/.exec(line)?.[1] ?? null
}
