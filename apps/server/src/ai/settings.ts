import { isDeepStrictEqual } from 'node:util'
import type { AiSettings as View } from '@juben/contract'
import { z } from 'zod'
import type { Db } from '../db/open.ts'
import { ApiError, changedMeanwhile } from '../errors.ts'
import { Queue } from '../queue.ts'
import type { SecretsFile } from '../secrets-file.ts'
import { readSetting, SETTINGS, writeSetting } from '../services.ts'
import { listModels, tryOut } from './client.ts'
import type { Connection, Patience } from './client.ts'
import { DEFAULT_GUIDE } from './guide.ts'

/** 地址和密钥记在一起。这把密钥只能发给这个地址。 */
const secretSchema = z.object({ url: z.string(), key: z.string().min(1) })
type Secret = z.infer<typeof secretSchema>

/** 刚填的接口。没有重新填密钥，就用存着的那一把。 */
interface Typed {
  url: string
  key?: string | undefined
}

/** 文字 AI 接口和写作要求。 */
export class AiSettings {
  private readonly db: Db
  private readonly secrets: SecretsFile
  private readonly patience: Patience
  /** 存完一次再存下一次，地址和密钥才不会各是各的。 */
  private readonly saving = new Queue()

  constructor({ db, secrets, patience }: { db: Db; secrets: SecretsFile; patience: Patience }) {
    this.db = db
    this.secrets = secrets
    this.patience = patience
  }

  /** 填好的接口。没填过，或者密钥是给别的地址用的，返回 null。排着队读，不会读到存了一半的。 */
  connection(): Promise<Connection | null> {
    return this.saving.add(async () => {
      const [url, model, secret] = await Promise.all([
        readSetting(this.db, SETTINGS.aiUrl),
        readSetting(this.db, SETTINGS.aiModel),
        this.secret(),
      ])
      return model && secret && secret.url === url ? { ...secret, model } : null
    })
  }

  /** 填好的接口，没填好就说清楚。 */
  async require(): Promise<Connection> {
    const connection = await this.connection()
    if (!connection) throw new ApiError('invalid', '还没有填文字 AI 接口，请管理员到「设置」的「AI 写作」里填好')
    return connection
  }

  async guide(): Promise<string> {
    return (await readSetting(this.db, SETTINGS.aiGuide)) ?? DEFAULT_GUIDE
  }

  /** 给管理员看的，没有密钥。 */
  async read(): Promise<View> {
    const [connection, guide, url, model] = await Promise.all([
      this.connection(),
      this.guide(),
      readSetting(this.db, SETTINGS.aiUrl),
      readSetting(this.db, SETTINGS.aiModel),
    ])
    return {
      url: url ?? '',
      model: model ?? '',
      hasKey: connection !== null,
      guide,
      isDefaultGuide: guide === DEFAULT_GUIDE,
    }
  }

  /** 这个接口有哪些模型。 */
  async models(typed: Typed): Promise<string[]> {
    return listModels(await this.withKey(typed), this.patience)
  }

  /** 换成这个接口。先试着问一句，通了才存。 */
  async connect({ model, ...typed }: Typed & { model: string }): Promise<void> {
    const secret = await this.withKey(typed)
    await tryOut({ ...secret, model }, this.patience)
    await this.saving.add(async () => {
      // 先写密钥。中途断电的话，地址对不上，就当作没填过，不会把密钥发错地方。
      if (typed.key) await this.secrets.write('ai', secret)
      // 试的时候别人可能换了密钥，试过的那一把已经不算数了。
      else if (!isDeepStrictEqual(await this.secret(), secret)) throw changedMeanwhile('密钥')
      await this.db.$transaction(async (tx) => {
        await writeSetting(tx, SETTINGS.aiUrl, secret.url)
        await writeSetting(tx, SETTINGS.aiModel, model)
      })
    })
  }

  /** null 表示恢复成默认的。 */
  async saveGuide(guide: string | null): Promise<void> {
    // 和默认的一样就不用存，以后默认的更新了会跟着变。
    if (guide === null || guide === DEFAULT_GUIDE) {
      await this.db.setting.deleteMany({ where: { key: SETTINGS.aiGuide } })
    } else {
      await writeSetting(this.db, SETTINGS.aiGuide, guide)
    }
  }

  private async withKey({ url, key }: Typed): Promise<Secret> {
    if (key) return { url, key }
    await this.saving.done()
    const secret = await this.secret()
    if (!secret) throw new ApiError('invalid', '请填密钥')
    if (secret.url !== url) throw new ApiError('invalid', '换了接口地址，要重新填密钥')
    return secret
  }

  private secret(): Promise<Secret | null> {
    return this.secrets.read('ai', secretSchema)
  }
}
