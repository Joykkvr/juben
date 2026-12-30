import { z } from 'zod'

// 页面的安全策略不允许动态生成代码，所以关掉 Zod 的这项优化，否则控制台一直报错。
z.config({ jitless: true })

export const roleSchema = z.enum(['admin', 'editor', 'viewer'])
export type Role = z.infer<typeof roleSchema>
export const ROLE_LABELS: Record<Role, string> = { admin: '管理员', editor: '编辑', viewer: '只读' }

export const statusSchema = z.enum(['draft', 'review', 'approved'])
export type ScriptStatus = z.infer<typeof statusSchema>
export const STATUS_LABELS: Record<ScriptStatus, string> = {
  draft: '草稿',
  review: '待批准',
  approved: '已批准',
}

export const canEditScript = (role: Role, status: ScriptStatus): boolean => role !== 'viewer' && status !== 'approved'

/** 自动存的、手动存的、恢复之前存的、批准时存的。 */
export const versionKindSchema = z.enum(['auto', 'manual', 'before_restore', 'approval'])
export type VersionKind = z.infer<typeof versionKindSchema>
export const eventActionSchema = z.enum(['submit', 'withdraw', 'approve', 'reopen', 'restore'])
export type EventAction = z.infer<typeof eventActionSchema>

interface Someone {
  id: string
  role: Role
}
/** 标记已解决，或者重新打开。 */
export const canResolveComment = (me: Someone, authorId: string): boolean => me.role !== 'viewer' || me.id === authorId
export const canDeleteComment = (me: Someone, authorId: string): boolean => me.role === 'admin' || me.id === authorId

export const label = (what: string, max = 80) =>
  z.string().trim().min(1, `${what}不能为空`).max(max, `${what}最多 ${max} 个字`)

export const personName = label('名字', 20)
export const teamName = label('团队名', 40)
export const deviceName = label('电脑名', 60)
export const projectName = label('项目名')
export const scriptTitle = label('剧本名', 120)
export const versionName = label('版本名')
export const commentBody = label('评论', 2000)
/** 评论时的原文，太长的只留开头。 */
export const MAX_QUOTE_LENGTH = 200
export const targetSeconds = z.number().min(0.1, '目标时长至少 0.1 秒').max(600, '目标时长最多 600 秒')

export const idSchema = z.string().regex(/^[0-9a-z]{16}$/, '编号不对')
export const assetIdSchema = z.string().regex(/^[0-9a-f]{64}$/, '图片编号不对')
export const timeSchema = z.iso.datetime()

export const ERROR_STATUS = {
  invalid: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  invite_expired: 410,
  too_large: 413,
  unsupported: 415,
  internal: 500,
} as const
export type ErrorCode = keyof typeof ERROR_STATUS

/** 出错时的统一格式。message 是中文，可以直接给用户看。 */
export const errorSchema = z.object({
  error: z.object({
    code: z.enum(Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]]),
    message: z.string(),
  }),
})
