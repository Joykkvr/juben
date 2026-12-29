import { z } from 'zod'
import { statusSchema } from './common.ts'

/** 协作连接里除正文以外的通知。 */

export const documentName = (scriptId: string): string => `script:${scriptId}`
export const scriptIdOf = (name: string): string | null => /^script:([0-9a-z]{16})$/.exec(name)?.[1] ?? null

/**
 * 主机每 3 秒给每个窗口发一次心跳，页面 8 秒没收到就算断线。
 * 由主机来发，是因为浏览器会把后台窗口的定时器放慢到每分钟一次，页面自己发会误判断线。
 */
export const BEAT_INTERVAL_MS = 3_000
export const BEAT_TIMEOUT_MS = 8_000
/** 这段时间内改过，就算「正在写」。 */
export const WRITING_WINDOW_MS = 30_000

export const serverMessageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('beat') }),
  /** 有还没写进硬盘的改动。rev 每次改动加 1。 */
  z.object({ t: z.literal('dirty'), rev: z.number() }),
  /** rev 以及之前的改动都写进硬盘了。 */
  z.object({ t: z.literal('saved'), rev: z.number(), at: z.string() }),
  z.object({ t: z.literal('save-failed'), reason: z.string() }),
  /** 刚连上时，以及身份、剧本名、目标时长、状态有变化时发。 */
  z.object({
    t: z.literal('state'),
    canEdit: z.boolean(),
    status: statusSchema,
    title: z.string(),
    defaultTarget: z.number(),
    /** 主机的版本和剧本格式号。和页面自己的不一样，就该刷新页面。 */
    version: z.string(),
    format: z.number(),
  }),
  /** 剧本被删到回收站了。 */
  z.object({ t: z.literal('gone') }),
  /** 评论有变化，重新取一遍。 */
  z.object({ t: z.literal('comments') }),
  /** 存了新的版本，或者状态变了，重新取一遍。 */
  z.object({ t: z.literal('history') }),
  /** 整份内容被这个人换成了旧版本。 */
  z.object({ t: z.literal('restored'), by: z.string() }),
])
export type ServerMessage = z.infer<typeof serverMessageSchema>

/** 每个人在线状态里带的内容，其他人据此显示名字和「正在写」。 */
export const presenceSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), color: z.string() }),
  /** 正在写的内容块编号。30 秒没改就由本人移除，所以不用比对各台电脑的时钟。 */
  writing: z.array(z.string()).catch([]),
})
export type Presence = z.infer<typeof presenceSchema>
