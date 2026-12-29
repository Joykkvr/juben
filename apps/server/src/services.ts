import type { AssetStore } from './assets.ts'
import type { Backups } from './backup/backups.ts'
import type { Collab } from './collab/collab.ts'
import type { Db } from './db/open.ts'
import type { Visitors } from './status/visitors.ts'
import type { Upgrades } from './upgrade/upgrades.ts'

/** 各个接口共用的东西，启动时组装一次。 */
export interface Services {
  db: Db
  collab: Collab
  assets: AssetStore
  upgrades: Upgrades
  visitors: Visitors
  backups: Backups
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
} as const

export async function readSetting(db: Db, key: string): Promise<string | null> {
  return (await db.setting.findUnique({ where: { key } }))?.value ?? null
}

export async function writeSetting(db: Pick<Db, 'setting'>, key: string, value: string): Promise<void> {
  await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } })
}
