import { z } from 'zod'
import { agentAppSchema, agentSchema } from './agent.ts'
import { aiGuide, aiModel, aiSettingsSchema, MAX_NOTE_LENGTH, segmentCount } from './ai.ts'
import {
  commentBody,
  deviceName,
  eventActionSchema,
  idSchema,
  MAX_QUOTE_LENGTH,
  personName,
  projectName,
  roleSchema,
  scriptTitle,
  statusSchema,
  targetSeconds,
  teamName,
  timeSchema,
  versionKindSchema,
  versionName,
} from './common.ts'
import {
  feishuAppId,
  feishuReadySchema,
  feishuSecret,
  feishuSettingsSchema,
  feishuTable,
  MAX_TOPICS,
  topicSchema,
} from './feishu.ts'
import {
  modelChoiceSchema,
  modelRouteSchema,
  providerChanges,
  providerInput,
  providerSchema,
  routePolicy,
  typedEndpoint,
} from './providers.ts'
import { usageQuery, usageSchema, usageTaskQuery, usageTasksSchema } from './usage.ts'
import { MAX_WORKS, waitingSchema, workInput, workSchema } from './works.ts'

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
  /** AI 在不在写这一份。没写成的，只告诉能写的人。 */
  ai: z.enum(['idle', 'writing', 'failed']),
})
export type Script = z.infer<typeof scriptSchema>

const commentSchema = z.object({
  id: idSchema,
  author: personSchema,
  /** 已经删掉，但下面还有别人的回复时为 null。 */
  body: z.string().nullable(),
  createdAt: timeSchema,
})
export type Comment = z.infer<typeof commentSchema>

/** 一条评论和它下面的回复。 */
export const threadSchema = commentSchema.extend({
  /** 挂在哪个内容块上。那一块可能已经被删了。 */
  blockId: idSchema,
  /** 评论时的原文：选中的文字，没有选中就是这一块开头的文字。 */
  quote: z.string(),
  resolved: z.object({ by: z.string(), at: timeSchema }).nullable(),
  replies: z.array(commentSchema),
})
export type Thread = z.infer<typeof threadSchema>

const historyFields = { id: idSchema, at: timeSchema, by: z.string() }
/** 版本面板里的一行：存下的一个版本，或者谁做了什么。批准时存了版本，不再另列一行。 */
export const historyItemSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('version'), ...historyFields, kind: versionKindSchema, name: z.string().nullable() }),
  z.object({
    type: z.literal('event'),
    ...historyFields,
    action: eventActionSchema.exclude(['approve']),
    /** 恢复到哪个版本。那个版本过期清掉以后为 null。 */
    version: idSchema.nullable(),
  }),
])
export type HistoryItem = z.infer<typeof historyItemSchema>

export const trashItemSchema = z.object({
  type: z.enum(['project', 'script', 'work']),
  id: idSchema,
  name: z.string(),
  /** 剧本所在的项目名；项目和成品为 null。 */
  from: z.string().nullable(),
  deletedAt: timeSchema,
})
export type TrashItem = z.infer<typeof trashItemSchema>
const trashRef = z.object({ type: trashItemSchema.shape.type, id: idSchema })

/** 主机的版本，和管理员放在主机上的更新包。 */
export const upgradeSchema = z.object({
  /** 主机现在的版本。 */
  version: z.string(),
  package: z
    .object({
      version: z.string(),
      /** 里面有给哪几种电脑用的安装包，各自的外壳是哪一版。 */
      installers: z.array(z.object({ target: z.string(), shell: z.string() })),
    })
    .nullable(),
  /** 主机自己：不用更新、可以更新、有新版但自己装不了、正在装。 */
  status: z.enum(['current', 'ready', 'blocked', 'installing']),
  /** 装不了，或者上次没有更新成的原因。 */
  reason: z.string().nullable(),
  /** GitHub 上有没有新版。只告诉管理员；主机不是用应用打开的，自己更新不了，也是 null。 */
  news: z
    .object({
      /** 比主机新、也还没有放到主机上的那一版。没有就是 null。 */
      release: z
        .object({
          version: z.string(),
          notes: z.array(z.string()),
          /** 要从 GitHub 下载多少字节。只下变化的部分时，比整个更新包小得多。 */
          size: z.number(),
        })
        .nullable(),
      /** 正在下载时，下了多少，从 0 到 1。下好就自己装。 */
      done: z.number().nullable(),
      /** 最近一次看成是什么时候。 */
      checkedAt: timeSchema.nullable(),
      /** 最近一次没有看成的原因。 */
      failure: z.string().nullable(),
    })
    .nullable(),
})
export type Upgrade = z.infer<typeof upgradeSchema>

/** 每个开着的窗口隔这么久问一次主机有没有新版。主机也靠它知道谁开着 Plume。 */
export const UPGRADE_CHECK_MS = 60_000

/** 主机那台电脑现在怎么样。 */
export const hostStatusSchema = z.object({
  /** 同事能访问到的地址，例如 http://192.168.1.10:5190。没有连上网络时是空的。 */
  addresses: z.array(z.string()),
  /** 开着 Plume 的人，和各自开着的剧本名。 */
  online: z.array(personSchema.extend({ scripts: z.array(z.string()) })),
  /** 最近一次写进硬盘的剧本。还没有剧本时为 null。 */
  lastSave: z.object({ at: timeSchema, title: z.string() }).nullable(),
  /** 正写不进硬盘的剧本，主机会一直重试。 */
  unsaved: z.array(z.object({ id: idSchema, title: z.string(), reason: z.string() })),
  disk: z.object({
    /** 数据放在主机的哪个文件夹。 */
    directory: z.string(),
    freeBytes: z.number(),
    totalBytes: z.number(),
  }),
  backup: z.object({
    /** 备份到主机的哪个文件夹。 */
    directory: z.string(),
    /** 和剧本在同一块硬盘上，硬盘坏了会一起丢。 */
    isSameDisk: z.boolean(),
    isRunning: z.boolean(),
    /** 最近一次做成的。换过位置的话，可能在别的文件夹里。 */
    last: z
      .object({
        at: timeSchema,
        directory: z.string(),
        /** 主机上找不到或者坏了、所以没有备份的图片有几张。 */
        missingImages: z.number(),
        /** 正文坏了、打不开的剧本叫什么。有的话，以前的备份先不清理。 */
        damagedScripts: z.array(z.string()),
      })
      .nullable(),
    /** 最近一次没有做成。后来又做成了就是 null。 */
    failure: z.object({ at: timeSchema, reason: z.string() }).nullable(),
  }),
})
export type HostStatus = z.infer<typeof hostStatusSchema>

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
  /** 改自己的名字。 */
  updateMe: route({
    method: 'PATCH',
    path: '/api/me',
    access: 'viewer',
    body: z.object({ name: personName }),
    response: meSchema,
  }),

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

  comments: route({
    method: 'GET',
    path: '/api/scripts/:id/comments',
    access: 'viewer',
    params: byId,
    response: z.array(threadSchema),
  }),
  /** 编号由页面取。没等到回应时拿同一个编号再发一次，不会多出一条，内容用后来的。回复也一样。 */
  createComment: route({
    method: 'POST',
    path: '/api/scripts/:id/comments',
    access: 'viewer',
    params: byId,
    body: z.object({
      id: idSchema,
      blockId: idSchema,
      quote: z.string().max(MAX_QUOTE_LENGTH),
      body: commentBody,
    }),
    response: ok,
  }),
  replyComment: route({
    method: 'POST',
    path: '/api/comments/:id/replies',
    access: 'viewer',
    params: byId,
    body: z.object({ id: idSchema, body: commentBody }),
    response: ok,
  }),
  /** 只能改自己的。 */
  editComment: route({
    method: 'PATCH',
    path: '/api/comments/:id',
    access: 'viewer',
    params: byId,
    body: z.object({ body: commentBody }),
    response: ok,
  }),
  /** 管理员、编辑和写这条评论的人可以。 */
  resolveComment: route({
    method: 'POST',
    path: '/api/comments/:id/resolve',
    access: 'viewer',
    params: byId,
    body: z.object({ resolved: z.boolean() }),
    response: ok,
  }),
  /** 只能删自己的，管理员可以删任何人的。 */
  deleteComment: route({
    method: 'DELETE',
    path: '/api/comments/:id',
    access: 'viewer',
    params: byId,
    response: ok,
  }),

  /** 从新到旧。 */
  history: route({
    method: 'GET',
    path: '/api/scripts/:id/history',
    access: 'viewer',
    params: byId,
    response: z.array(historyItemSchema),
  }),
  saveVersion: route({
    method: 'POST',
    path: '/api/scripts/:id/versions',
    access: 'editor',
    params: byId,
    body: z.object({ name: versionName }),
    response: ok,
  }),
  version: route({
    method: 'GET',
    path: '/api/versions/:id',
    access: 'viewer',
    params: byId,
    /** 整份正文。 */
    response: z.object({ doc: z.looseObject({ type: z.literal('doc') }) }),
  }),
  restoreVersion: route({
    method: 'POST',
    path: '/api/versions/:id/restore',
    access: 'editor',
    params: byId,
    response: ok,
  }),
  /** 草稿 → 待批准。 */
  submitScript: route({
    method: 'POST',
    path: '/api/scripts/:id/submit',
    access: 'editor',
    params: byId,
    response: ok,
  }),
  /** 待批准 → 草稿。 */
  withdrawScript: route({
    method: 'POST',
    path: '/api/scripts/:id/withdraw',
    access: 'editor',
    params: byId,
    response: ok,
  }),
  /** 待批准 → 已批准，锁定，并存一个版本。 */
  approveScript: route({
    method: 'POST',
    path: '/api/scripts/:id/approve',
    access: 'admin',
    params: byId,
    response: ok,
  }),
  /** 已批准 → 草稿。 */
  reopenScript: route({
    method: 'POST',
    path: '/api/scripts/:id/reopen',
    access: 'admin',
    params: byId,
    response: ok,
  }),

  /** 成品清单：等着做的剧本，和做好的片子。 */
  works: route({
    method: 'GET',
    path: '/api/works',
    access: 'viewer',
    response: z.object({ waiting: z.array(waitingSchema), works: z.array(workSchema) }),
  }),
  /** 编号由页面给：没等到回应时再发一次，不会多出一部。 */
  addWorks: route({
    method: 'POST',
    path: '/api/works',
    access: 'editor',
    body: z.object({
      works: z
        .array(workInput.safeExtend({ id: idSchema, scriptId: idSchema.nullable() }))
        .min(1)
        .max(MAX_WORKS, `一次最多加 ${MAX_WORKS} 部，请分几次加`),
    }),
    response: ok,
  }),
  updateWork: route({
    method: 'PATCH',
    path: '/api/works/:id',
    access: 'editor',
    params: byId,
    /** updatedAt 是填的时候看到的，用来发现刚才有没有别人改过。editId 是哪个窗口：同一个窗口接着存的不拦。 */
    body: workInput.safeExtend({ updatedAt: timeSchema, editId: idSchema }),
    response: ok,
  }),
  trashWork: route({
    method: 'DELETE',
    path: '/api/works/:id',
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

  /** 只读的人也要看：他们的应用也要更新。 */
  upgrade: route({ method: 'GET', path: '/api/upgrade', access: 'viewer', response: upgradeSchema }),
  /** 去 GitHub 看看有没有新版，看完才回答。 */
  checkUpgrade: route({ method: 'POST', path: '/api/upgrade/check', access: 'admin', response: upgradeSchema }),
  /** 主机换成最新的那一版，然后重新启动。更新包还没有放在主机上时，先从 GitHub 下载。 */
  installUpgrade: route({ method: 'POST', path: '/api/upgrade/install', access: 'admin', response: upgradeSchema }),

  /** 有没有能用的模型，有哪些。没有时，除了管理员都不显示「AI 写分镜」。 */
  ai: route({
    method: 'GET',
    path: '/api/ai',
    access: 'viewer',
    /** model 是先选好的那个，在 models 里。 */
    response: z.object({ isReady: z.boolean(), model: z.string().nullable(), models: z.array(modelChoiceSchema) }),
  }),
  aiSettings: route({ method: 'GET', path: '/api/ai/settings', access: 'admin', response: aiSettingsSchema }),
  updateAiSettings: route({
    method: 'PATCH',
    path: '/api/ai/settings',
    access: 'admin',
    /** guide 是 null 表示恢复成默认的。 */
    body: z.object({ model: aiModel, guide: aiGuide.nullable() }).partial(),
    response: aiSettingsSchema,
  }),

  providers: route({
    method: 'GET',
    path: '/api/ai/providers',
    access: 'admin',
    response: z.array(providerSchema),
  }),
  /** 先试着问一句，通了才存。改的时候也一样，没有动接口和模型就不用试。 */
  addProvider: route({
    method: 'POST',
    path: '/api/ai/providers',
    access: 'admin',
    body: providerInput,
    response: providerSchema,
  }),
  updateProvider: route({
    method: 'PATCH',
    path: '/api/ai/providers/:id',
    access: 'admin',
    params: byId,
    body: providerChanges,
    response: providerSchema,
  }),
  /** 密钥一起删掉。以前的用量还在。 */
  removeProvider: route({
    method: 'DELETE',
    path: '/api/ai/providers/:id',
    access: 'admin',
    params: byId,
    response: ok,
  }),
  /** 密钥改好了、充过值了，重新照常用它。 */
  restoreProvider: route({
    method: 'POST',
    path: '/api/ai/providers/:id/restore',
    access: 'admin',
    params: byId,
    response: providerSchema,
  }),
  /** 列出这个接口有哪些模型。 */
  aiModels: route({
    method: 'POST',
    path: '/api/ai/models',
    access: 'admin',
    body: typedEndpoint,
    response: z.object({ models: z.array(z.string()) }),
  }),
  /** 试着问一句，返回等了多少毫秒。什么都不存。 */
  testProvider: route({
    method: 'POST',
    path: '/api/ai/test',
    access: 'admin',
    body: typedEndpoint.extend({ model: aiModel }),
    response: z.object({ ms: z.int() }),
  }),
  modelRoutes: route({
    method: 'GET',
    path: '/api/ai/routes',
    access: 'admin',
    response: z.array(modelRouteSchema),
  }),
  updateModelRoute: route({
    method: 'PATCH',
    path: '/api/ai/routes',
    access: 'admin',
    body: z.object({
      key: aiModel,
      policy: routePolicy.optional(),
      /** 供应商的编号，按先后排。没有写到的排在后面。 */
      order: z.array(idSchema).max(100).optional(),
    }),
    response: z.array(modelRouteSchema),
  }),

  /** 用 AI 写了多少、花了多少。带着筛选，所以用 POST。 */
  usage: route({ method: 'POST', path: '/api/usage', access: 'editor', body: usageQuery, response: usageSchema }),
  /** 一条一条的，新的在前面。 */
  usageTasks: route({
    method: 'POST',
    path: '/api/usage/tasks',
    access: 'editor',
    body: usageTaskQuery,
    response: usageTasksSchema,
  }),

  /**
   * 让 AI 把小故事写成分镜。不等它写完，写得怎么样看协作连接里的 state。
   * 返回写在哪一份剧本里：已经有分镜的，会另建一份。
   */
  writeStoryboard: route({
    method: 'POST',
    path: '/api/scripts/:id/storyboard',
    access: 'editor',
    params: byId,
    body: z.object({
      segments: segmentCount,
      note: z.string().trim().max(MAX_NOTE_LENGTH, `补充要求最多 ${MAX_NOTE_LENGTH} 个字`),
      /** 没说就用先选好的那个。 */
      model: aiModel.optional(),
    }),
    response: z.object({ id: idSchema }),
  }),

  /** 能不能从飞书里挑选题来写。打开了，表格和文字 AI 接口也都填好了才能。 */
  feishu: route({
    method: 'GET',
    path: '/api/feishu',
    access: 'editor',
    response: feishuReadySchema,
  }),
  switchFeishu: route({
    method: 'PATCH',
    path: '/api/feishu',
    access: 'admin',
    body: feishuReadySchema.pick({ isOn: true }),
    response: feishuReadySchema,
  }),
  feishuSettings: route({
    method: 'GET',
    path: '/api/feishu/settings',
    access: 'admin',
    response: feishuSettingsSchema,
  }),
  /** 先从头到尾读一次，读到了才存。换了应用就要带上密钥。 */
  updateFeishuSettings: route({
    method: 'PATCH',
    path: '/api/feishu/settings',
    access: 'admin',
    body: z.object({ appId: feishuAppId, secret: feishuSecret.optional(), table: feishuTable }),
    /** found 是读到了几条选题。 */
    response: feishuSettingsSchema.extend({ found: z.number() }),
  }),
  /** 热点机器人最近几天选的，新的一批在前面。 */
  topics: route({ method: 'GET', path: '/api/topics', access: 'editor', response: z.array(topicSchema) }),
  /** 每条建一份剧本，让 AI 接着写，不等它写完；以前没写成的，用原来那份。返回哪几份开始写了：别人刚写过的跳过。 */
  writeTopics: route({
    method: 'POST',
    path: '/api/projects/:id/topics',
    access: 'editor',
    params: byId,
    body: z.object({
      topics: z.array(topicSchema.shape.id).min(1, '先勾上要写的选题').max(MAX_TOPICS, `一次最多写 ${MAX_TOPICS} 条`),
      segments: segmentCount,
      model: aiModel.optional(),
    }),
    response: z.object({ ids: z.array(idSchema) }),
  }),

  /** 让主机那台电脑上的 Claude Code、Codex 这些读写剧本。 */
  agent: route({ method: 'GET', path: '/api/agent', access: 'admin', response: agentSchema }),
  /** 只能在主机那台电脑上改。谁打开的，Agent 改的就算谁的。projects 是 null 表示全部。 */
  updateAgent: route({
    method: 'PATCH',
    path: '/api/agent',
    access: 'admin',
    body: z.object({ isOn: z.boolean(), projects: z.array(idSchema).max(1000).nullable() }).partial(),
    response: agentSchema,
  }),
  /** 替这个应用写好它的配置文件，只动 Plume 自己的那一条。 */
  connectAgentApp: route({
    method: 'POST',
    path: '/api/agent/apps/:app',
    access: 'admin',
    params: z.object({ app: agentAppSchema }),
    response: agentSchema,
  }),

  hostStatus: route({ method: 'GET', path: '/api/host', access: 'admin', response: hostStatusSchema }),
  /** 马上备份一次。不等它做完，做得怎么样看 hostStatus。 */
  backUp: route({ method: 'POST', path: '/api/host/backup', access: 'admin', response: ok }),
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
