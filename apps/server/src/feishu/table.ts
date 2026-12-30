import { TOPIC_DAYS, topicSchema } from '@juben/contract'
import type { Topic } from '@juben/contract'
import { z } from 'zod'
import { ApiError } from '../errors.ts'
import type { FeishuApp, FeishuClient } from './client.ts'

/** 热点机器人写选题的那张数据表，和用到的四列。改了名字就读不到，会说清楚少了哪一个。 */
const TABLE = '每日选题'
const NUMBER = '选题编号'
const TITLE = '标题'
const SCORE = '总分'
const BODY = '本条'
const COLUMNS = [NUMBER, TITLE, SCORE, BODY]
/** 最新的这么多行里，一定有最近几天的：机器人一天两批，一批最多 3 条。 */
const NEWEST = 100

export interface TopicRow extends Omit<Topic, 'script'> {
  /** 是那一批的第几条。 */
  no: number
  /** 这一条的全文：标题、来源、介绍、原文链接、出场角色和小故事。 */
  text: string
}

export interface FeishuConnection extends FeishuApp {
  /** 表格的链接，最后一段是它的编号。 */
  table: string
}

/** 今天和前几天，按北京时间，今天在前面。 */
export const recentDays = (now: Date): string[] =>
  Array.from({ length: TOPIC_DAYS }, (_, i) =>
    new Date(now.getTime() + (8 - 24 * i) * 3_600_000).toISOString().slice(0, 10),
  )

/** 单元格里的文字。文本是一段一段的，公式多包着一层，数字就是数字，空的可能整个没有。 */
function textIn(cell: unknown): string {
  if (typeof cell === 'string' || typeof cell === 'number') return String(cell)
  if (Array.isArray(cell)) return cell.map(textIn).join('')
  const { text, value } = (cell ?? {}) as { text?: unknown; value?: unknown }
  return text === undefined && value === undefined ? '' : textIn(text ?? value)
}

/** 整行都是空的时候，可能没有 fields。 */
const rowSchema = z.object({ record_id: z.string(), fields: z.record(z.string(), z.unknown()).nullish() })

/** 编号像「2026/12/29 15:00 第1条」，早先的没有写几点。测试的编号不是日期开头，和空的一样不要。 */
function toTopic({ record_id: id, fields }: z.infer<typeof rowSchema>): TopicRow[] {
  const cell = (name: string) => textIn(fields?.[name]).trim()
  const text = cell(BODY)
  const number = /^(\d{4})\/(\d\d)\/(\d\d)(?:\s+(\d?\d:\d\d))?\s*第\s*(\d+)\s*条/.exec(cell(NUMBER))
  if (!number || !text) return []
  const [, year, month, date, time, no] = number
  const [firstLine = '', ...rest] = text.split('\n')
  const score = Number.parseFloat(cell(SCORE))
  return [
    {
      id,
      day: `${year}-${month}-${date}`,
      time: time?.padStart(5, '0') ?? null,
      no: Number(no),
      title: cell(TITLE) || firstLine.trim(),
      score: Number.isNaN(score) ? null : score,
      story: (/^小故事[：:]([^]*)/m.exec(text)?.[1] ?? rest.join('\n')).trim(),
      url: topicSchema.shape.url.safeParse(/^原文[：:]\s*(\S+)/m.exec(text)?.[1]).data ?? null,
      text,
    },
  ]
}

/** 新的一批在前面，一批里按第几条排。 */
const inOrder = (a: TopicRow, b: TopicRow) => {
  const [one, other] = [a, b].map(({ day, time }) => `${day} ${time ?? ''}`) as [string, string]
  return one === other ? a.no - b.no : one < other ? 1 : -1
}

const pageOf = <T>(item: z.ZodType<T>) =>
  z.object({ items: z.array(item).nullish(), has_more: z.boolean().nullish(), page_token: z.string().nullish() })

/** 读机器人最近几天选的题。没读成时抛出来的，都能直接给用户看。 */
export async function readTopics(client: FeishuClient, { table, ...app }: FeishuConnection): Promise<TopicRow[]> {
  const ask = client.open(app, table.split('/').at(-1)!)
  const all = async <T>(path: string, item: z.ZodType<T>): Promise<T[]> => {
    const items: T[] = []
    let next = ''
    do {
      const query = new URLSearchParams({ page_size: '100', ...(next && { page_token: next }) })
      const page = await ask(`${path}?${query}`, pageOf(item))
      items.push(...(page.items ?? []))
      next = (page.has_more && page.page_token) || ''
    } while (next)
    return items
  }

  const tables = await all('/tables', z.object({ table_id: z.string(), name: z.string() }))
  const found = tables.find(({ name }) => name === TABLE)
  if (!found) throw new ApiError('invalid', `这张表格里没有「${TABLE}」这个数据表，可能改过名字`)
  const path = `/tables/${found.table_id}`
  const fields = await all(`${path}/fields`, z.object({ field_name: z.string() }))
  const missing = COLUMNS.filter((column) => !fields.some(({ field_name }) => field_name === column))
  if (missing.length > 0) {
    const names = missing.map((column) => `「${column}」`).join('')
    throw new ApiError('invalid', `「${TABLE}」里没有${names}这几列，可能改过名字`)
  }
  const { items } = await ask(`${path}/records/search?page_size=${NEWEST}`, pageOf(rowSchema), {
    field_names: COLUMNS,
    sort: [{ field_name: NUMBER, desc: true }],
  })
  const days = recentDays(new Date())
  return (items ?? [])
    .flatMap(toTopic)
    .filter(({ day }) => days.includes(day))
    .sort(inOrder)
}
