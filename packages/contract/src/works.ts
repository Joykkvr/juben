import { z } from 'zod'
import { idSchema, label, timeSchema } from './common.ts'

/** 一次最多加几部。 */
export const MAX_WORKS = 500
/** 一部最多填几个平台。 */
export const MAX_POSTS = 20
const MAX_PLATFORM = 40

/** 常见平台的网址。认得出就不用自己填，不在里面的照样能用。 */
const SITES = {
  'douyin.com': '抖音',
  'iesdouyin.com': '抖音',
  'xiaohongshu.com': '小红书',
  'xhslink.com': '小红书',
  'kuaishou.com': '快手',
  'bilibili.com': 'B站',
  'b23.tv': 'B站',
  'weibo.com': '微博',
  'weibo.cn': '微博',
}
/** 填平台时给人挑的。 */
export const PLATFORMS = [...new Set(Object.values(SITES)), '视频号']

/** 网址是哪个平台的，没见过的就用网站名。 */
export function platformOf(url: string): string {
  const site = new URL(url).hostname.replace(/^www\./, '')
  return Object.entries(SITES).find(([known]) => `.${site}`.endsWith(`.${known}`))?.[1] ?? site.slice(0, MAX_PLATFORM)
}

/** 一段文字里的网址。碰到空格、中文，或者逗号后面的另一个网址，就算完；外面的括号和后面的标点不算。 */
export const WEB_LINK = /https?:\/\/(?:(?![,;|]+https?:)[\x21-\x7e])*[\w/=&%#@~$+-]/i
const ALL_LINKS = new RegExp(WEB_LINK.source, 'gi')

/** 找出一段文字里的网址。抖音、小红书里「复制链接」给的是一整段话，网址夹在中间。 */
export const findLinks = (text: string): string[] => (text.match(ALL_LINKS) ?? []).filter((link) => URL.canParse(link))

/** 可以空着的一段文字。 */
const optional = (what: string, max: number) => z.string().trim().max(max, `${what}最多 ${max} 个字`)

const link = optional('链接', 2000).transform((text, ctx) => {
  const [found = ''] = findLinks(text)
  if (text && !found) {
    ctx.addIssue({ code: 'custom', message: '里面没有找到网址，网址是 http 开头的' })
    return z.NEVER
  }
  return found
})

/** 发到了哪个平台。没写平台的，看链接是哪家的。 */
const post = z
  .object({
    platform: optional('平台', MAX_PLATFORM),
    url: link,
    date: z.literal('').or(z.iso.date('日期要写成 2026-12-30 这样')),
  })
  .transform((typed) => ({ ...typed, platform: typed.platform || (typed.url && platformOf(typed.url)) }))
export type Post = z.output<typeof post>

/** 一部做好的片子。空着的都是空字符串，和表单里一样。 */
export const workInput = z
  .object({
    title: label('片名', 120),
    place: optional('成片在哪', 500),
    posts: z
      .array(post)
      .max(MAX_POSTS, `一部片子最多填 ${MAX_POSTS} 个平台`)
      .superRefine((posts, ctx) => {
        for (const [index, { platform, date }] of posts.entries()) {
          if (!platform && date) ctx.addIssue({ code: 'custom', path: [index, 'platform'], message: '平台不能为空' })
        }
      })
      // 剩下没有平台的，就是整行都空着的。
      .transform((posts) => posts.filter(({ platform }) => platform)),
    note: optional('备注', 500),
  })
  .refine(({ place, posts }) => place || posts.length > 0, {
    path: ['place'],
    message: '成片在哪和发到了哪，至少填一样',
  })
export type WorkInput = z.output<typeof workInput>

export const workSchema = z.object({
  id: idSchema,
  title: z.string(),
  place: z.string(),
  posts: z.array(z.object({ platform: z.string(), url: z.string(), date: z.string() })),
  note: z.string(),
  /** 照哪份剧本做的，在哪个项目里。手工加的、剧本已经删掉的是 null。 */
  script: z.object({ id: idSchema, project: z.string() }).nullable(),
  updatedAt: timeSchema,
  updatedBy: z.string(),
})
export type Work = z.infer<typeof workSchema>

/** 批准了，还没有填过成片的剧本。 */
export const waitingSchema = z.object({
  scriptId: idSchema,
  title: z.string(),
  project: z.string(),
  approvedAt: timeSchema,
})
export type Waiting = z.infer<typeof waitingSchema>
