import { z } from 'zod'
import { aiKey, aiModel, aiUrl } from './ai.ts'
import { idSchema, label, timeSchema } from './common.ts'

/** vendor 用自己的模型；relay 一把密钥能用好几家的模型；team 是公司里别的电脑上的 Atelier。 */
export type PresetKind = 'vendor' | 'relay' | 'team'

export interface Preset {
  id: string
  name: string
  kind: PresetKind
  /** 空的要自己填。 */
  url: string
  /** 到哪里申请密钥。 */
  keyUrl: string | null
  /** 有的接口列不出模型，就先给这几个来选。 */
  models: readonly string[]
}

const preset = (
  kind: PresetKind,
  id: string,
  name: string,
  url: string,
  keyUrl: string | null,
  models: readonly string[] = [],
): Preset => ({ id, name, kind, url, keyUrl, models })

/** 常用的几家，都能用 OpenAI 那种格式接。选好以后只要填密钥。 */
export const PRESETS: readonly Preset[] = [
  preset('vendor', 'deepseek', 'DeepSeek', 'https://api.deepseek.com', 'https://platform.deepseek.com/api_keys'),
  preset(
    'vendor',
    'volcengine',
    '火山方舟',
    'https://ark.cn-beijing.volces.com/api/v3',
    'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey',
  ),
  preset(
    'vendor',
    'qwen',
    '通义千问',
    'https://dashscope.aliyuncs.com/compatible-mode/v1',
    'https://bailian.console.aliyun.com/model/settings/api-key',
    ['qwen-plus', 'qwen-max'],
  ),
  preset('vendor', 'moonshot', 'Kimi', 'https://api.moonshot.cn/v1', 'https://platform.kimi.com/console/api-keys'),
  preset(
    'vendor',
    'zhipu',
    '智谱',
    'https://open.bigmodel.cn/api/paas/v4',
    'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
  ),
  preset('vendor', 'openai', 'OpenAI', 'https://api.openai.com/v1', 'https://platform.openai.com/api-keys'),
  preset(
    'vendor',
    'anthropic',
    'Anthropic',
    'https://api.anthropic.com/v1',
    'https://platform.claude.com/settings/keys',
    ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'],
  ),
  preset(
    'vendor',
    'gemini',
    'Google Gemini',
    'https://generativelanguage.googleapis.com/v1beta/openai',
    'https://aistudio.google.com/apikey',
  ),
  preset(
    'relay',
    'siliconcloud',
    '硅基流动',
    'https://api.siliconflow.cn/v1',
    'https://cloud.siliconflow.cn/account/ak',
  ),
  preset('relay', 'openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/settings/keys'),
  preset('relay', 'tuzi', 'Tuzi', 'https://api.tu-zi.com/v1', 'https://api.tu-zi.com'),
  preset('relay', 'openai-hk', 'OpenAI-HK', 'https://api.openai-hk.com/v1', 'https://www.openai-hk.com/v3/ai'),
  preset('team', 'atelier', 'Atelier 网关', '', null),
]

/** 域名的最后两段。同一家在不同地区的地址，只有前面几段不一样。 */
const siteOf = (url: string): string => new URL(url).hostname.split('.').slice(-2).join('.')

/** 这个地址是哪一家的。认不出来就是 null。 */
export function presetOf(url: string): Preset | null {
  if (!URL.canParse(url)) return null
  if (new URL(url).pathname.startsWith('/gateway/v1')) return PRESETS.find(({ kind }) => kind === 'team')!
  return PRESETS.find((item) => item.url && siteOf(item.url) === siteOf(url)) ?? null
}

/** Atelier「共享本机供应商」里给的地址只有 IP 和端口，写文字的接口在它下面。别的写法原样返回。 */
export function gatewayUrl(typed: string): string {
  const [, host] = /^\s*(?:http:\/\/)?([\w.-]+:\d+)(?:\/gateway\/v1)?\/?\s*$/.exec(typed) ?? []
  return host ? `http://${host}/gateway/v1/openai` : typed
}

/** 同一个模型在各家的编号写法不一样：有的前面带厂商，有的大小写不同。去掉这些，才认得出是同一个。 */
export const modelKey = (id: string): string => id.slice(id.lastIndexOf('/') + 1).toLowerCase()

/** 编号里带着这些词的，不是写文字的模型。 */
const NOT_WRITING = [
  // 图片
  'image|seedream|seededit|dall-?e|flux|banana|midjourney|cogview|imagen|ideogram|recraft|irag|kolors|hidream|sdxl',
  // 视频
  'video|seedance|sora|veo|kling|hailuo|vidu|cogvideox|wan|wanx|i2v|t2v|pixverse|runway|luma',
  // 声音
  'tts|speech|asr|whisper|transcribe|transcription|audio|realtime|music|cosyvoice|sensevoice|voice',
  // 别的
  'embeddings?|bge|rerank(er)?|moderations?|ocr|3d',
].join('|')
const NOT_WRITING_WORD = new RegExp(`(^|[^a-z0-9])(${NOT_WRITING})(?![a-z])`, 'i')

/** 看编号像不像写文字的模型。只用来把别的先收起来，认错了也还能选。 */
export const isForWriting = (id: string): boolean => !NOT_WRITING_WORD.test(id)

export const MAX_MODELS = 50

/** 每百万 tokens 多少元。没填就是 null，用了多少钱算不出来。 */
const price = z.number('单价要填数字').min(0, '单价不能是负的').max(100_000, '单价太大了').nullable()

export const providerModel = z.object({
  /** 接口认的编号。 */
  id: aiModel,
  /** 给人看的名字，空的就显示编号。 */
  name: z.string().trim().max(60, '别名最多 60 个字'),
  input: price,
  output: price,
})
export type ProviderModel = z.infer<typeof providerModel>

const providerModels = z
  .array(providerModel)
  .min(1, '至少选一个模型')
  .max(MAX_MODELS, `一家最多选 ${MAX_MODELS} 个模型`)
  .refine((models) => new Set(models.map(({ id }) => id)).size === models.length, '有两个模型的编号一样')

export const providerInput = z.object({ name: label('名称', 40), url: aiUrl, key: aiKey, models: providerModels })
export type ProviderInput = z.infer<typeof providerInput>
/** 只带要改的。换了地址就要连密钥一起带上。 */
export const providerChanges = providerInput.extend({ isOn: z.boolean() }).partial()
export type ProviderChanges = z.infer<typeof providerChanges>

/** 还没存的接口。已经存过的带上编号，不重新填密钥就用存着的那一把，地址要和存的时候一样。 */
export const typedEndpoint = z.object({ id: idSchema.optional(), url: aiUrl, key: aiKey.optional() })
export type TypedEndpoint = z.infer<typeof typedEndpoint>

/** 密钥不对，或者欠费了。先用别家的，都不行才轮到它；写成了一次就自动去掉。 */
export const faultSchema = z.object({
  kind: z.enum(['key', 'balance']),
  /** 接口的原话。 */
  reason: z.string(),
  at: timeSchema,
})
export type Fault = z.infer<typeof faultSchema>

/** 一家文字 AI 接口。密钥填好以后谁都看不到，只能换新的。 */
export const providerSchema = z.object({
  id: idSchema,
  name: z.string(),
  url: z.string(),
  /** 换过电脑、从备份恢复以后，密钥要重新填。 */
  hasKey: z.boolean(),
  isOn: z.boolean(),
  models: z.array(providerModel),
  lastUsedAt: timeSchema.nullable(),
  fault: faultSchema.nullable(),
})
export type Provider = z.infer<typeof providerSchema>

export const routePolicy = z.enum(['order', 'cheap', 'round_robin'])
export type RoutePolicy = z.infer<typeof routePolicy>
export const POLICY_LABELS: Record<RoutePolicy, string> = {
  order: '自定义顺序',
  cheap: '最便宜',
  round_robin: '轮流',
}

/** 一个模型有哪几家能用，先用谁。关着的、没有密钥的不在里面。 */
export const modelRouteSchema = z.object({
  /** modelKey 算出来的。 */
  key: z.string(),
  name: z.string(),
  policy: routePolicy,
  /** 按先后排好的。 */
  members: z.array(
    z.object({
      provider: idSchema,
      /** 这一家的编号。 */
      model: z.string(),
      /** 每百万 tokens 多少元。没有填全就是 null，挑便宜的时候排在最后。 */
      price: z.object({ input: z.number(), output: z.number() }).nullable(),
      fault: faultSchema.nullable(),
    }),
  ),
  /** 下一次先问谁。几家都有毛病时是 null。 */
  next: idSchema.nullable(),
})
export type ModelRoute = z.infer<typeof modelRouteSchema>

/** 写分镜时能选的模型。 */
export const modelChoiceSchema = z.object({ key: z.string(), name: z.string() })
export type ModelChoice = z.infer<typeof modelChoiceSchema>
