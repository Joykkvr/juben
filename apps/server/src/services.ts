import type { Providers } from './ai/providers.ts'
import type { AiSettings } from './ai/settings.ts'
import type { Writer } from './ai/writer.ts'
import type { AgentApps } from './agent/apps.ts'
import type { AgentConnection } from './agent/connection.ts'
import type { AssetStore } from './assets.ts'
import type { Backups } from './backup/backups.ts'
import type { Collab } from './collab/collab.ts'
import type { Db } from './db/open.ts'
import type { FeishuSettings } from './feishu/settings.ts'
import type { Topics } from './feishu/topics.ts'
import type { Visitors } from './status/visitors.ts'
import type { Upgrades } from './upgrade/upgrades.ts'
import type { UsageLog } from './usage/log.ts'

/** 各个接口共用的东西，启动时组装一次。 */
export interface Services {
  db: Db
  collab: Collab
  assets: AssetStore
  upgrades: Upgrades
  visitors: Visitors
  backups: Backups
  providers: Providers
  ai: AiSettings
  usage: UsageLog
  writer: Writer
  feishu: FeishuSettings
  topics: Topics
  agent: AgentConnection
  agentApps: AgentApps
  dataDir: string
  /** 只有本机知道的钥匙，用来首次设置和以第一位管理员的身份进入。 */
  ownerKey: string
  hostId: string
  version: string
  port: () => number
}

export const SETTINGS = {
  hostId: 'host_id',
  teamName: 'team_name',
  ownerId: 'owner_id',
  lastBackup: 'last_backup',
  /** 先选好的模型。 */
  aiModel: 'ai_model',
  /** 每个模型的几家供应商怎么排。 */
  aiRoutes: 'ai_routes',
  /** 没改过就没有这一项，用默认的。 */
  aiGuide: 'ai_guide',
  /** 开关：on 或 off。没动过就没有这一项。 */
  feishuSwitch: 'feishu_switch',
  feishuApp: 'feishu_app',
  feishuTable: 'feishu_table',
  /** 谁打开了 Agent 连接，Agent 改的都算这个人的。关着时是空的。 */
  agentOwner: 'agent_owner',
  /** Agent 能读写哪几个项目，是一串编号。null 或者没有这一项，都是全部。 */
  agentProjects: 'agent_projects',
} as const

export async function readSetting(db: Db, key: string): Promise<string | null> {
  return (await db.setting.findUnique({ where: { key } }))?.value ?? null
}

export async function writeSetting(db: Pick<Db, 'setting'>, key: string, value: string): Promise<void> {
  await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } })
}
