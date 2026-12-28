import { z } from 'zod'
import {
  deviceName,
  idSchema,
  personName,
  projectName,
  roleSchema,
  scriptTitle,
  statusSchema,
  targetSeconds,
  teamName,
  timeSchema,
} from './common.ts'

/** 一个接口的全部约定。主机用它校验和注册，页面用它调用，两边不会对不上。 */
export interface Route<P extends z.ZodType, B extends z.ZodType, R extends z.ZodType> {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  path: string
  /** public 不用登录；viewer 表示登录就行；editor、admin 表示至少要这个身份。 */
  access: 'public' | 'viewer' | 'editor' | 'admin'
  params: P
  body: B
  response: R
}

const none = z.object({})
const byId = z.object({ id: idSchema })
const ok = z.object({ ok: z.literal(true) })

function route<R extends z.ZodType, P extends z.ZodType = typeof none, B extends z.ZodType = typeof none>(
  definition: Pick<Route<P, B, R>, 'method' | 'path' | 'access' | 'response'> & { params?: P; body?: B },
): Route<P, B, R> {
  return { params: none as unknown as P, body: none as unknown as B, ...definition }
}

export const healthSchema = z.object({
  hostId: z.string(),
  /** 还没设置过时为 null。 */
  teamName: z.string().nullable(),
  version: z.string(),
})

export const personSchema = z.object({ id: idSchema, name: z.string(), color: z.string() })
export type Person = z.infer<typeof personSchema>

export const meSchema = z.object({
  user: personSchema.extend({ role: roleSchema }),
  teamName: z.string(),
  version: z.string(),
})
export type Me = z.infer<typeof meSchema>

export const memberSchema = personSchema.extend({
  role: roleSchema,
  /** 第一位管理员，不能停用或改身份。 */
  isOwner: z.boolean(),
  disabled: z.boolean(),
  /** 还没用过、也没过期的邀请。 */
  inviteExpiresAt: timeSchema.nullable(),
  devices: z.array(z.object({ id: idSchema, name: z.string(), lastSeenAt: timeSchema })),
})
export type Member = z.infer<typeof memberSchema>

/** 邀请码只在生成时出现一次，主机只存摘要。 */
export const inviteSchema = z.object({ links: z.array(z.string()), expiresAt: timeSchema })
export type Invite = z.infer<typeof inviteSchema>

export const projectSchema = z.object({
  id: idSchema,
  name: z.string(),
  scriptCount: z.number(),
  updatedAt: timeSchema,
})
export type Project = z.infer<typeof projectSchema>

export const scriptSchema = z.object({
  id: idSchema,
  projectId: idSchema,
  title: z.string(),
  status: statusSchema,
  defaultTarget: z.number(),
  segmentCount: z.number(),
  shotCount: z.number(),
  totalTenths: z.number(),
  updatedAt: timeSchema,
  updatedBy: z.string(),
})
export type Script = z.infer<typeof scriptSchema>

export const trashItemSchema = z.object({
  type: z.enum(['project', 'script']),
  id: idSchema,
  name: z.string(),
  /** 剧本所在的项目名；项目自己为 null。 */
  from: z.string().nullable(),
  deletedAt: timeSchema,
})
export type TrashItem = z.infer<typeof trashItemSchema>
const trashRef = z.object({ type: trashItemSchema.shape.type, id: idSchema })

export const MAX_MARKDOWN_LENGTH = 2_000_000

export const api = {
  owner: route({
    method: 'POST',
    path: '/api/owner',
    access: 'public',
    body: z.object({
      key: z.string(),
      deviceName,
      /** 只有第一次设置时需要。 */
      setup: z.object({ teamName, name: personName }).optional(),
    }),
    response: meSchema,
  }),
  join: route({
    method: 'POST',
    path: '/api/join',
    access: 'public',
    body: z.object({ code: z.string().max(100), deviceName }),
    response: meSchema,
  }),
  me: route({ method: 'GET', path: '/api/me', access: 'viewer', response: meSchema }),

  members: route({
    method: 'GET',
    path: '/api/members',
    access: 'admin',
    response: z.array(memberSchema),
  }),
  createMember: route({
    method: 'POST',
    path: '/api/members',
    access: 'admin',
    body: z.object({ name: personName, role: roleSchema }),
    response: inviteSchema,
  }),
  updateMember: route({
    method: 'PATCH',
    path: '/api/members/:id',
    access: 'admin',
    params: byId,
    body: z.object({ name: personName, role: roleSchema, disabled: z.boolean() }).partial(),
    response: ok,
  }),
  inviteMember: route({
    method: 'POST',
    path: '/api/members/:id/invite',
    access: 'admin',
    params: byId,
    response: inviteSchema,
  }),
  revokeDevice: route({
    method: 'DELETE',
    path: '/api/devices/:id',
    access: 'admin',
    params: byId,
    response: ok,
  }),

  projects: route({
    method: 'GET',
    path: '/api/projects',
    access: 'viewer',
    response: z.array(projectSchema),
  }),
  createProject: route({
    method: 'POST',
    path: '/api/projects',
    access: 'editor',
    body: z.object({ name: projectName }),
    response: projectSchema,
  }),
  renameProject: route({
    method: 'PATCH',
    path: '/api/projects/:id',
    access: 'editor',
    params: byId,
    body: z.object({ name: projectName }),
    response: ok,
  }),
  trashProject: route({
    method: 'DELETE',
    path: '/api/projects/:id',
    access: 'editor',
    params: byId,
    response: ok,
  }),

  scripts: route({
    method: 'GET',
    path: '/api/projects/:id/scripts',
    access: 'viewer',
    params: byId,
    response: z.array(scriptSchema),
  }),
  script: route({
    method: 'GET',
    path: '/api/scripts/:id',
    access: 'viewer',
    params: byId,
    response: scriptSchema,
  }),
  createScript: route({
    method: 'POST',
    path: '/api/scripts',
    access: 'editor',
    body: z.object({
      projectId: idSchema,
      title: scriptTitle,
      /** 导入时带上 Markdown 原文，由主机识别并写入。 */
      markdown: z.string().max(MAX_MARKDOWN_LENGTH, '内容太长').optional(),
    }),
    response: scriptSchema,
  }),
  updateScript: route({
    method: 'PATCH',
    path: '/api/scripts/:id',
    access: 'editor',
    params: byId,
    body: z.object({ title: scriptTitle, projectId: idSchema, defaultTarget: targetSeconds }).partial(),
    response: scriptSchema,
  }),
  copyScript: route({
    method: 'POST',
    path: '/api/scripts/:id/copy',
    access: 'editor',
    params: byId,
    response: scriptSchema,
  }),
  trashScript: route({
    method: 'DELETE',
    path: '/api/scripts/:id',
    access: 'editor',
    params: byId,
    response: ok,
  }),

  trash: route({
    method: 'GET',
    path: '/api/trash',
    access: 'editor',
    response: z.array(trashItemSchema),
  }),
  restore: route({
    method: 'POST',
    path: '/api/trash/restore',
    access: 'editor',
    body: trashRef,
    response: ok,
  }),
  purge: route({
    method: 'POST',
    path: '/api/trash/purge',
    access: 'admin',
    body: trashRef,
    response: ok,
  }),
}

/** 不走 JSON 的接口：上传、下载。 */
export const paths = {
  health: '/health',
  collab: '/collab',
  assets: '/api/assets',
  asset: (id: string) => `/api/assets/${id}`,
  thumbnail: (id: string) => `/api/assets/${id}/thumbnail`,
  excel: (scriptId: string) => `/api/scripts/${scriptId}/export.xlsx`,
}

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const assetSchema = z.object({ id: z.string(), width: z.number(), height: z.number() })
