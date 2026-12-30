import { z } from 'zod'
import { label, timeSchema } from './common.ts'

/** 整台主机同时最多让 AI 写这么多份，多的排队。 */
export const AI_AT_ONCE = 3
/** 一次最多写几格，和默认写几格。 */
export const MAX_SEGMENTS = 6
export const DEFAULT_SEGMENTS = 2
export const segmentCount = z.int().min(1, '至少写 1 格').max(MAX_SEGMENTS, `一次最多写 ${MAX_SEGMENTS} 格`)
export const MAX_NOTE_LENGTH = 500
export const MAX_GUIDE_LENGTH = 20_000

/** 公司内网里的地址。http 不加密，只能用在这些地方。 */
const INSIDE = [
  // 内网网段和本机
  /^(10|127|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\.[\d.]+$/,
  /^\[(::1|fe[89ab][\da-f]:.*|f[cd][\da-f]{2}:.*)\]$/,
  // 不带点的电脑名
  /^[^.[]+$/,
  /\.local$/,
]

/** OpenAI 格式的接口填到 /v1 为止。连着后面那一截抄来的，去掉就能用。 */
const TAIL = /\/+(chat\/completions|models)?\/*$/

/** 核对接口地址，并整理成一样的写法，换没换地址才比得出来。 */
export const aiUrl = label('接口地址', 500).transform((typed, ctx) => {
  const refuse = (message: string) => {
    ctx.addIssue({ code: 'custom', message })
    return z.NEVER
  }
  const url = URL.canParse(typed) ? new URL(typed) : null
  if (!url || !/^https?:$/.test(url.protocol)) return refuse('接口地址要以 http:// 或 https:// 开头')
  if (url.username || url.password || url.search || url.hash) return refuse('接口地址里不能带账号密码、? 和 #')
  if (url.protocol === 'http:' && !INSIDE.some((pattern) => pattern.test(url.hostname))) {
    return refuse('外网的接口地址要以 https:// 开头，不然密钥会在路上被别人看到')
  }
  return url.origin + url.pathname.replace(TAIL, '')
})

export const aiKey = label('密钥', 500).regex(/^[\x21-\x7e]+$/, '密钥里不能有空格、换行和中文，请重新复制')
export const aiModel = label('模型', 200)
export const aiGuide = label('写作要求', MAX_GUIDE_LENGTH)

/** 除了密钥以外都能看。密钥填好以后谁都看不到，只能换新的。 */
export const aiSettingsSchema = z.object({
  /** 还没填过时，地址和模型是空的。 */
  url: z.string(),
  model: z.string(),
  hasKey: z.boolean(),
  /** 每次写分镜之前先给 AI 看的要求。 */
  guide: z.string(),
  isDefaultGuide: z.boolean(),
})
export type AiSettings = z.infer<typeof aiSettingsSchema>

/** 一份剧本里 AI 现在怎么样。没写成的原因留到下一次写，或者主机重启；只能看的人收不到。 */
export const aiStateSchema = z.discriminatedUnion('state', [
  /** first 是刚写好的第一格。 */
  z.object({ state: z.literal('idle'), first: z.string().optional() }),
  z.object({ state: z.literal('writing'), by: z.string() }),
  z.object({ state: z.literal('failed'), reason: z.string(), at: timeSchema }),
])
export type AiState = z.infer<typeof aiStateSchema>
