import { modelKey } from '@juben/contract'
import type { AiSettings as View, ModelChoice } from '@juben/contract'
import type { Db } from '../db/open.ts'
import { ApiError } from '../errors.ts'
import { readSetting, SETTINGS, writeSetting } from '../services.ts'
import { DEFAULT_GUIDE } from './guide.ts'
import type { Providers } from './providers.ts'

interface Choices {
  isReady: boolean
  /** 没有另外选的时候用这个。 */
  model: string | null
  models: ModelChoice[]
}

/** 写分镜时先选好哪个模型，和写作要求。 */
export class AiSettings {
  private readonly db: Db
  private readonly providers: Providers

  constructor({ db, providers }: { db: Db; providers: Providers }) {
    this.db = db
    this.providers = providers
  }

  async choices(): Promise<Choices> {
    const [routes, saved] = await Promise.all([this.providers.routes(), readSetting(this.db, SETTINGS.aiModel)])
    const models = routes.map(({ key, name }) => ({ key, name }))
    const chosen = models.find(({ key }) => saved !== null && key === modelKey(saved)) ?? models[0]
    return { isReady: chosen !== undefined, model: chosen?.key ?? null, models }
  }

  /** 这次用哪个模型。没有说就用先选好的，没有能用的就说清楚。 */
  async pick(wanted?: string): Promise<string> {
    const { model, models } = await this.choices()
    if (model === null) {
      throw new ApiError('invalid', '还没有能用的文字 AI 接口，请管理员到「设置」的「供应商」里加一家')
    }
    if (wanted === undefined) return model
    if (!models.some(({ key }) => key === wanted)) throw new ApiError('invalid', '这个模型现在用不了，请换一个')
    return wanted
  }

  async guide(): Promise<string> {
    return (await readSetting(this.db, SETTINGS.aiGuide)) ?? DEFAULT_GUIDE
  }

  async read(): Promise<View> {
    const [{ model }, guide] = await Promise.all([this.choices(), this.guide()])
    return { model, guide, isDefaultGuide: guide === DEFAULT_GUIDE }
  }

  async saveModel(model: string): Promise<void> {
    const { models } = await this.choices()
    if (!models.some(({ key }) => key === model)) throw new ApiError('invalid', '没有这个模型')
    await writeSetting(this.db, SETTINGS.aiModel, model)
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
}
