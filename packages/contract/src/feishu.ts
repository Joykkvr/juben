import { z } from 'zod'
import { idSchema, label } from './common.ts'

/** 列出最近几天的选题，今天也算一天。 */
export const TOPIC_DAYS = 3
/** 一次最多写几条。 */
export const MAX_TOPICS = 10

// 名字照飞书后台上写的来，抄的时候对得上。后面留一个空格，和接着的中文隔开。
export const feishuAppId = label('App ID ', 100).regex(
  /^cli_[\da-z]+$/i,
  'App ID 是 cli_ 开头的一串字母和数字，请重新复制',
)
export const feishuSecret = label('App Secret ', 200).regex(
  /^[\x21-\x7e]+$/,
  'App Secret 里不能有空格、换行和中文，请重新复制',
)

/** 核对多维表格的链接，只留是哪一个表格。 */
export const feishuTable = label('表格链接', 2000).transform((typed, ctx) => {
  const refuse = (message: string) => {
    ctx.addIssue({ code: 'custom', message })
    return z.NEVER
  }
  const url = URL.canParse(typed) ? new URL(typed) : null
  if (url?.protocol !== 'https:' || !url.hostname.endsWith('.feishu.cn')) {
    return refuse('表格链接要以 https:// 开头，而且是飞书（feishu.cn）的网址')
  }
  const [, kind, id = ''] = url.pathname.split('/')
  if (kind === 'wiki') return refuse('这是知识库里的链接，Plume 读不了。要用中间是 /base/ 的多维表格链接')
  if (kind !== 'base' || !/^[\da-z]+$/i.test(id)) {
    return refuse('这不是多维表格的链接。打开热点机器人的表格，把浏览器地址栏里的网址整个复制过来')
  }
  return `${url.origin}/base/${id}`
})

/** 从哪张表格读选题。密钥填好以后谁都看不到，只能换新的。 */
export const feishuSettingsSchema = z.object({
  /** 还没填过时，这两项是空的。 */
  appId: z.string(),
  table: z.string(),
  hasSecret: z.boolean(),
})
export type FeishuSettings = z.infer<typeof feishuSettingsSchema>

/** 能不能从飞书里挑选题来写。 */
export const feishuReadySchema = z.object({
  /** 管理员打开了没有。关着的时候，填好的都留着。 */
  isOn: z.boolean(),
  /** 还差哪一样没填。都填好了是 null。 */
  missing: z.enum(['table', 'ai']).nullable(),
})
export type FeishuReady = z.infer<typeof feishuReadySchema>

/** 选题写成了哪份剧本。 */
export const topicScriptSchema = z.object({
  id: idSchema,
  title: z.string(),
  /** unfinished 是还没有镜头，也没有在写：没写成，或者写到一半主机重启了。再勾一次会接着用这一份。 */
  state: z.enum(['writing', 'unfinished', 'written']),
})
export type TopicScript = z.infer<typeof topicScriptSchema>

/** 热点机器人选的一条。 */
export const topicSchema = z.object({
  /** 这一行在飞书里的编号。 */
  id: z.string(),
  /** 哪一天的，按北京时间。一天有好几批时还写着几点，没有写的是 null。 */
  day: z.iso.date(),
  time: z.string().nullable(),
  title: z.string(),
  /** 满分 10 分。没有打分时为 null。 */
  score: z.number().nullable(),
  /** 脚本。认不出哪一段是脚本时，是除了标题以外的全部内容。 */
  story: z.string(),
  /** 原来那条视频的网址。 */
  url: z.url({ protocol: /^https?$/ }).nullable(),
  /** 还没有人写过的是 null。 */
  script: topicScriptSchema.nullable(),
})
export type Topic = z.infer<typeof topicSchema>
