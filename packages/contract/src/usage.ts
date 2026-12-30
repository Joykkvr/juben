import { z } from 'zod'
import { idSchema, timeSchema } from './common.ts'

export const usageRange = z.enum(['today', '7d', '30d', '90d', 'all'])
export type UsageRange = z.infer<typeof usageRange>
/** 从哪里让 AI 写的：剧本页，或者飞书选题。 */
export const usageSource = z.enum(['script', 'topic'])
export type UsageSource = z.infer<typeof usageSource>
export const SOURCE_LABELS: Record<UsageSource, string> = { script: '剧本', topic: '选题' }

export const usageQuery = z.object({
  /** team 只有管理员能看。 */
  scope: z.enum(['mine', 'team']),
  range: usageRange,
  /** 只看这个人的。看团队时才有用。 */
  member: idSchema.optional(),
})
export type UsageQuery = z.infer<typeof usageQuery>

/** 几条加在一起。 */
const sum = {
  count: z.int(),
  /** 多少元。算不出来的没有加进去。 */
  cost: z.number(),
  /** 算不出花了多少的有几条。 */
  unpriced: z.int(),
}

export const usageSchema = z.object({
  totals: z.object({
    ...sum,
    failed: z.int(),
    /** 前面同样长的一段花了多少。看全部时没有。 */
    before: z.number().nullable(),
    sources: z.record(usageSource, z.int()),
    /** 这一段里用过的人，和团队里一共能用的人。 */
    active: z.int(),
    members: z.int(),
  }),
  /** 一根柱子是一天，还是从周一开始的一周。 */
  bucket: z.enum(['day', 'week']),
  trend: z.array(z.object({ start: z.iso.date(), cost: z.number() })),
  models: z.array(z.object({ key: z.string(), label: z.string(), ...sum })),
  projects: z.array(z.object({ key: z.string(), label: z.string(), ...sum })),
  /** 只有看团队时有。 */
  people: z.array(z.object({ key: z.string(), label: z.string(), ...sum })),
})
export type Usage = z.infer<typeof usageSchema>
export type UsageRow = Usage['models'][number]

export const usageStatus = z.enum(['all', 'done', 'failed', 'unpriced'])
export type UsageStatus = z.infer<typeof usageStatus>

export const usageTaskQuery = usageQuery.extend({
  status: usageStatus,
  project: z.string().optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
  source: usageSource.optional(),
  /** 前面已经拿过几条。 */
  skip: z.int().min(0),
})
export type UsageTaskQuery = z.infer<typeof usageTaskQuery>

/** 可以点来筛选的一项。 */
const tag = z.object({ key: z.string(), label: z.string() })

/** 让 AI 写了一份。 */
export const usageTaskSchema = z.object({
  id: idSchema,
  at: timeSchema,
  /** 写在哪份剧本里。彻底删除了的没有编号。 */
  script: idSchema.nullable(),
  title: z.string(),
  project: tag,
  model: z.string(),
  provider: tag,
  member: tag,
  source: usageSource,
  seconds: z.number(),
  /** 多少元。没有填单价，或者接口没说用了多少，就是 null。 */
  cost: z.number().nullable(),
  tokens: z.object({ input: z.int(), output: z.int() }).nullable(),
  /** 没写成的原因。 */
  failure: z.string().nullable(),
})
export type UsageTask = z.infer<typeof usageTaskSchema>

export const usageTasksSchema = z.object({
  total: z.int(),
  tasks: z.array(usageTaskSchema),
  /** 后面还有时，下一次的 skip。 */
  next: z.int().nullable(),
})
export type UsageTasks = z.infer<typeof usageTasksSchema>
