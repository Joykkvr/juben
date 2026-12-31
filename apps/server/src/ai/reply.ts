import { parseSeconds, toSize } from '@juben/script'
import type { Storyboard } from '@juben/script'
import { z } from 'zod'

/** 一格最多写几镜。 */
export const MAX_SHOTS = 20
const MAX_TEXT_LENGTH = 2_000
/** 一镜里最多几句台词，一条文案最多几个话题。 */
const MAX_LINES = 20
/** 没写时长，或者写得看不懂，先按这么多算，反正后面还要凑成正好。 */
const USUAL_SECONDS = 3
const MAX_ISSUES = 8

const text = z.string('要写成文字').trim().max(MAX_TEXT_LENGTH, `最多 ${MAX_TEXT_LENGTH} 个字`)
const filled = text.min(1, '不能是空的')
/** 可以不写。 */
const optional = text.nullish().transform((value) => value ?? '')
/** 应该一项一条，只写成一段也认。 */
const list = z
  .union([z.array(text), text.transform((one) => [one])], '要写成一项一条的文字')
  .nullish()
  .transform((items) => (items ?? []).filter(Boolean))

/** 写成什么、写没写都行，看不懂的自己补。 */
const anything = z.unknown().optional()

const shotSchema = z.object(
  {
    size: anything.transform((value) => toSize(typeof value === 'string' ? value.trim() : value)),
    seconds: anything.transform((value) => parseSeconds(String(value)) ?? USUAL_SECONDS),
    visual: filled,
    camera: optional,
    angle: optional,
    look: optional,
    sound: optional,
    dialogue: list.refine((lines) => lines.length <= MAX_LINES, `最多 ${MAX_LINES} 句`),
  },
  '要写成一镜',
)

const storyboardSchema = (count: number) => {
  const segment = z.object(
    {
      title: optional,
      shots: z.array(shotSchema, '要写成一镜一项').min(1, '至少写 1 镜').max(MAX_SHOTS, `最多 ${MAX_SHOTS} 镜`),
    },
    '要写成一格',
  )
  const post = z.object(
    {
      title: filled,
      body: filled,
      tags: list.transform((tags) => tags.flatMap((tag) => tag.split(/[#＃\s]+/).filter(Boolean)).slice(0, MAX_LINES)),
    },
    '没有写发布文案',
  )
  return z.object({
    segments: z.array(segment, '没有写分镜').refine((all) => all.length === count, {
      error: ({ input }) => `要正好 ${count} 格，现在是 ${(input as unknown[]).length} 格`,
    }),
    post,
  })
}

/** 「segments[0].shots[1].visual」 */
const placeOf = (path: PropertyKey[]): string =>
  path.reduce<string>(
    (place, key) => (typeof key === 'number' ? `${place}[${key}]` : place ? `${place}.${String(key)}` : String(key)),
    '',
  )

/** 去掉思考过程，和 JSON 前后的话。 */
export const answerOnly = (answer: string): string => answer.split('</think>').at(-1)!

/** 读出 AI 写的分镜和文案。不合格时说明哪里不对，好让它改。 */
export function readReply(answer: string, segments: number): { storyboard: Storyboard } | { problem: string } {
  const said = answerOnly(answer)
  const [from, to] = [said.indexOf('{'), said.lastIndexOf('}')]
  if (from === -1 || to < from) return { problem: '没有找到 JSON' }
  let json: unknown
  try {
    json = JSON.parse(said.slice(from, to + 1))
  } catch {
    // 系统的报错里带着原文，不往外传。
    return { problem: '不是合法的 JSON。检查有没有写完，文字里的英文双引号要换成「」' }
  }
  const result = storyboardSchema(segments).safeParse(json)
  if (result.success) return { storyboard: result.data }
  const problems = result.error.issues.slice(0, MAX_ISSUES).map(({ path, message }) => `${placeOf(path)}：${message}`)
  return { problem: problems.join('\n') }
}
