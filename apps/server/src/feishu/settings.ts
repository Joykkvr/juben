import { isDeepStrictEqual } from 'node:util'
import type { FeishuSettings as View } from '@juben/contract'
import { z } from 'zod'
import type { Db } from '../db/open.ts'
import { ApiError, changedMeanwhile } from '../errors.ts'
import { Queue } from '../queue.ts'
import type { SecretsFile } from '../secrets-file.ts'
import { readSetting, SETTINGS, writeSetting } from '../services.ts'
import type { FeishuApp, FeishuClient } from './client.ts'
import { readTopics } from './table.ts'
import type { FeishuConnection } from './table.ts'

/** 应用编号和密钥记在一起，换了编号就不会拿错密钥。 */
const secretSchema = z.object({ appId: z.string(), secret: z.string().min(1) })

/** 从哪张飞书表格读选题。 */
export class FeishuSettings {
  private readonly db: Db
  private readonly secrets: SecretsFile
  private readonly client: FeishuClient
  /** 存完一次再存下一次，编号和密钥才不会各是各的。 */
  private readonly saving = new Queue()

  constructor({ db, secrets, client }: { db: Db; secrets: SecretsFile; client: FeishuClient }) {
    this.db = db
    this.secrets = secrets
    this.client = client
  }

  /** 打开了没有。没动过开关的，填过表格就算打开：0.5.0 还没有开关，更新以后要照样能用。 */
  async isOn(): Promise<boolean> {
    const [saved, table] = await Promise.all([
      readSetting(this.db, SETTINGS.feishuSwitch),
      readSetting(this.db, SETTINGS.feishuTable),
    ])
    return saved ? saved === 'on' : table !== null
  }

  /** 只管开和关，填好的都留着。 */
  turn(isOn: boolean): Promise<void> {
    return writeSetting(this.db, SETTINGS.feishuSwitch, isOn ? 'on' : 'off')
  }

  /** 填好的表格。没填过，或者密钥是给别的应用用的，返回 null。排着队读，不会读到存了一半的。 */
  connection(): Promise<FeishuConnection | null> {
    return this.saving.add(async () => {
      const [appId, table, app] = await Promise.all([
        readSetting(this.db, SETTINGS.feishuApp),
        readSetting(this.db, SETTINGS.feishuTable),
        this.app(),
      ])
      return table && app?.appId === appId ? { ...app, table } : null
    })
  }

  /** 给管理员看的，没有密钥。 */
  async read(): Promise<View> {
    const [connection, appId, table] = await Promise.all([
      this.connection(),
      readSetting(this.db, SETTINGS.feishuApp),
      readSetting(this.db, SETTINGS.feishuTable),
    ])
    return { appId: appId ?? '', table: table ?? '', hasSecret: connection !== null }
  }

  /** 换成这张表格。先从头到尾读一遍，读到了才存。返回读到了几条选题。 */
  async connect({ appId, secret, table }: { appId: string; secret?: string | undefined; table: string }) {
    const app = secret ? { appId, secret } : await this.stored(appId)
    const topics = await readTopics(this.client, { ...app, table })
    await this.saving.add(async () => {
      // 先写密钥。中途断电的话，编号对不上，就当作没填过。
      if (secret) await this.secrets.write('feishu', app)
      // 试的时候别人可能换了密钥，试过的那一把已经不算数了。
      else if (!isDeepStrictEqual(await this.app(), app)) throw changedMeanwhile(' App Secret')
      await this.db.$transaction(async (tx) => {
        await writeSetting(tx, SETTINGS.feishuApp, app.appId)
        await writeSetting(tx, SETTINGS.feishuTable, table)
      })
    })
    return topics.length
  }

  /** 没有重新填密钥，就用存着的那一把。 */
  private async stored(appId: string): Promise<FeishuApp> {
    await this.saving.done()
    const app = await this.app()
    if (!app) throw new ApiError('invalid', '请填 App Secret')
    if (app.appId !== appId) throw new ApiError('invalid', '换了飞书应用，要重新填 App Secret')
    return app
  }

  private app(): Promise<FeishuApp | null> {
    return this.secrets.read('feishu', secretSchema)
  }
}
