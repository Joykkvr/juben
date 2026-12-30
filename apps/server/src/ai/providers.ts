import { isDeepStrictEqual } from 'node:util'
import { faultSchema, modelKey, providerModel, routePolicy } from '@juben/contract'
import type {
  Fault,
  ModelRoute,
  Provider,
  ProviderChanges,
  ProviderInput,
  ProviderModel,
  RoutePolicy,
  TypedEndpoint,
} from '@juben/contract'
import { newId } from '@juben/script'
import { z } from 'zod'
import type { Provider as Row } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError, changedMeanwhile, notFound } from '../errors.ts'
import { Queue } from '../queue.ts'
import type { SecretsFile } from '../secrets-file.ts'
import { readSetting, SETTINGS, writeSetting } from '../services.ts'
import { listModels, tryOut } from './client.ts'
import type { AiError, Connection, Endpoint, Patience } from './client.ts'

/** 地址和密钥记在一起。这把密钥只能发给这个地址。 */
const endpointSchema = z.object({ url: z.string(), key: z.string().min(1) })
/** 每家一把，按编号找。坏了一把，别的还能用。 */
const keysSchema = z.record(z.string(), endpointSchema.nullable().catch(null))
type Keys = z.infer<typeof keysSchema>

const modelsSchema = z.array(providerModel)

/** 每个模型的几家怎么排。没有动过的不在里面。 */
const arrangementsSchema = z.record(
  z.string(),
  z.object({ policy: routePolicy.default('order'), order: z.array(z.string()).default([]) }),
)
type Arrangements = z.infer<typeof arrangementsSchema>

/** 能去问的一家，连同它的单价。 */
export interface Candidate extends Connection {
  id: string
  name: string
  /** modelKey 算出来的，各家都一样。model 是这一家自己的写法。 */
  modelKey: string
  price: Pick<ProviderModel, 'input' | 'output'>
}

/** 一个模型的几家，按先后排好了。 */
interface Route {
  key: string
  name: string
  policy: RoutePolicy
  members: { provider: Provider; model: ProviderModel }[]
}

const isFine = ({ provider }: Route['members'][number]) => provider.fault === null
const priceOf = ({ model: { input, output } }: Route['members'][number]) =>
  input === null || output === null ? null : { input, output }
/** 挑便宜的时候按这个比，没有填全单价的排在最后。 */
const costOf = (member: Route['members'][number]) => {
  const price = priceOf(member)
  return price ? price.input + price.output : Infinity
}

const view = (row: Row, keys: Keys): Provider => ({
  id: row.id,
  name: row.name,
  url: row.url,
  hasKey: keys[row.id]?.url === row.url,
  isOn: row.isOn,
  models: modelsSchema.parse(JSON.parse(row.models)),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  fault: row.fault === null ? null : faultSchema.parse(JSON.parse(row.fault)),
})

interface ProvidersOptions {
  db: Db
  secrets: SecretsFile
  patience: Patience
}

/** 几家文字 AI 接口，和每个模型先用哪一家。 */
export class Providers {
  private readonly db: Db
  private readonly secrets: SecretsFile
  private readonly patience: Patience
  /** 存完一次再存下一次，地址和密钥才不会各是各的。读也排队，不会读到存了一半的。 */
  private readonly saving = new Queue()
  /** 轮流用的模型，上一次先问的是谁。重新启动以后从头轮起。 */
  private readonly turns = new Map<string, string>()

  constructor({ db, secrets, patience }: ProvidersOptions) {
    this.db = db
    this.secrets = secrets
    this.patience = patience
  }

  /** 0.4 只能填一家，密钥单独放着。升级以后第一次打开时，记到那一家的名下。 */
  async open(): Promise<void> {
    const old = await this.secrets.read('ai', endpointSchema)
    if (!old) return
    const keys = await this.keys()
    const rows = await this.db.provider.findMany({ where: { url: old.url } })
    const owner = rows.find(({ id }) => !keys[id])
    if (owner) await this.secrets.write('providers', { ...keys, [owner.id]: old })
  }

  /** 先加的在前面。 */
  list(): Promise<Provider[]> {
    return this.saving.add(async () => {
      const [rows, keys] = await Promise.all([
        this.db.provider.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
        this.keys(),
      ])
      return rows.map((row) => view(row, keys))
    })
  }

  /** 先试着问一句，通了才存。 */
  async add({ name, url, key, models }: ProviderInput): Promise<Provider> {
    const endpoint = { url, key }
    await tryOut({ ...endpoint, model: models[0]!.id }, this.patience)
    return this.saving.add(async () => {
      const id = newId()
      const keys = await this.saveKey(id, endpoint)
      const row = await this.db.provider.create({
        data: { id, name, url, models: JSON.stringify(models), isOn: true, createdAt: new Date() },
      })
      return view(row, keys)
    })
  }

  /** 动了接口就试一试，加了模型就试新加的。关着的先不试。 */
  async update(id: string, { name, url, key, models, isOn }: ProviderChanges): Promise<Provider> {
    const before = await this.find(id)
    const isMoved = url !== undefined && url !== before.url
    const known = new Set(before.models.map((model) => model.id))
    const isNew = isMoved || key !== undefined
    const all = models ?? before.models
    const toTry = isNew ? all[0] : all.find((model) => !known.has(model.id))
    const isTrying = toTry !== undefined && (isOn ?? before.isOn)
    const endpoint = isNew || isTrying ? await this.endpointOf({ id, url: url ?? before.url, key }) : null
    if (endpoint && isTrying) await tryOut({ ...endpoint, model: toTry.id }, this.patience)

    return this.saving.add(async () => {
      // 试的时候别人可能删掉了它。
      if ((await this.db.provider.count({ where: { id } })) === 0) throw notFound('供应商')
      // 先写密钥。中途断电的话，地址对不上，就当作没填过，不会把密钥发错地方。
      if (endpoint && key !== undefined) await this.saveKey(id, endpoint)
      // 别人也可能换了密钥，试过的那一把已经不算数了。
      else if (endpoint && !isDeepStrictEqual((await this.keys())[id], endpoint)) throw changedMeanwhile('密钥')
      const row = await this.db.provider.update({
        where: { id },
        data: {
          ...(name !== undefined && { name }),
          ...(url !== undefined && { url }),
          ...(models && { models: JSON.stringify(models) }),
          ...(isOn !== undefined && { isOn }),
          ...(isNew && { fault: null }),
        },
      })
      return view(row, await this.keys())
    })
  }

  remove(id: string): Promise<void> {
    return this.saving.add(async () => {
      const { count } = await this.db.provider.deleteMany({ where: { id } })
      if (count === 0) throw notFound('供应商')
      await this.saveKey(id, null)
    })
  }

  /** 重新照常用它。 */
  async restore(id: string): Promise<Provider> {
    const { count } = await this.db.provider.updateMany({ where: { id }, data: { fault: null } })
    if (count === 0) throw notFound('供应商')
    return this.find(id)
  }

  /** 这个接口有哪些模型。 */
  async models(typed: TypedEndpoint): Promise<string[]> {
    return listModels(await this.endpointOf(typed), this.patience)
  }

  /** 试着问一句，返回等了多少毫秒。 */
  async test({ model, ...typed }: TypedEndpoint & { model: string }): Promise<number> {
    return tryOut({ ...(await this.endpointOf(typed)), model }, this.patience)
  }

  async routes(): Promise<ModelRoute[]> {
    return (await this.table()).map((route) => ({
      key: route.key,
      name: route.name,
      policy: route.policy,
      members: route.members.map((member) => ({
        provider: member.provider.id,
        model: member.model.id,
        price: priceOf(member),
        fault: member.provider.fault,
      })),
      next: this.inTurn(route).find(isFine)?.provider.id ?? null,
    }))
  }

  /** 改一个模型的几家怎么排。没有说到的不变。 */
  async arrange(
    key: string,
    changes: { policy?: RoutePolicy | undefined; order?: string[] | undefined },
  ): Promise<void> {
    if (!(await this.table()).some((route) => route.key === key)) throw new ApiError('invalid', '没有这个模型')
    await this.saving.add(async () => {
      const all = await this.arrangements()
      const { policy, order } = all[key] ?? { policy: 'order', order: [] }
      const next = { policy: changes.policy ?? policy, order: changes.order ?? order }
      await writeSetting(this.db, SETTINGS.aiRoutes, JSON.stringify({ ...all, [key]: next }))
    })
  }

  /** 用这个模型写的时候，依次去问谁。有毛病的排在最后：别家都不行才轮到它。 */
  async candidates(key: string): Promise<Candidate[]> {
    const route = (await this.table()).find((one) => one.key === key)
    if (!route) return []
    const members = this.inTurn(route)
    const sorted = [...members.filter(isFine), ...members.filter((member) => !isFine(member))]
    this.turns.set(key, sorted[0]!.provider.id)
    const keys = await this.saving.add(() => this.keys())
    return sorted.flatMap(({ provider: { id, name, url }, model }) => {
      const endpoint = keys[id]
      // 刚才那一下可能换了地址。
      if (endpoint?.url !== url) return []
      return {
        ...endpoint,
        id,
        name,
        model: model.id,
        modelKey: key,
        price: { input: model.input, output: model.output },
      }
    })
  }

  /** 写成了一次，说明它是好的。 */
  async succeeded({ id }: Candidate): Promise<void> {
    await this.db.provider.updateMany({ where: { id }, data: { lastUsedAt: new Date(), fault: null } })
  }

  /** 密钥不对，或者欠费了，记下来，以后先用别家的。 */
  async failed({ id, key }: Candidate, { kind, message }: AiError): Promise<void> {
    if (kind !== 'key' && kind !== 'balance') return
    // 刚换了密钥的，错的是原来那一把。
    if ((await this.keys())[id]?.key !== key) return
    const fault: Fault = { kind, reason: message, at: new Date().toISOString() }
    await this.db.provider.updateMany({ where: { id }, data: { fault: JSON.stringify(fault) } })
  }

  /** 每个模型一条，先加的供应商、排在前面的模型在前面。 */
  private async table(): Promise<Route[]> {
    const [providers, all] = await Promise.all([this.list(), this.arrangements()])
    const groups = new Map<string, Route['members']>()
    for (const provider of providers.filter(({ isOn, hasKey }) => isOn && hasKey)) {
      for (const model of provider.models) {
        const key = modelKey(model.id)
        groups.set(key, [...(groups.get(key) ?? []), { provider, model }])
      }
    }
    return [...groups].map(([key, members]) => {
      const { policy, order } = all[key] ?? { policy: 'order' as const, order: [] }
      const placeOf = ({ provider: { id } }: Route['members'][number]) => {
        const place = order.indexOf(id)
        return place < 0 ? Infinity : place
      }
      const compare = policy === 'cheap' ? costOf : placeOf
      return {
        key,
        name: members.find(({ model }) => model.name)?.model.name ?? members[0]!.model.id.split('/').at(-1)!,
        policy,
        // 两个都是 Infinity 时相减是 NaN，要另外比；一样的就保持加进来的先后。
        members: members.sort((a, b) => (compare(a) === compare(b) ? 0 : compare(a) - compare(b))),
      }
    })
  }

  /** 轮流用的，从上次先问的后面一家开始。 */
  private inTurn({ key, policy, members }: Route): Route['members'] {
    if (policy !== 'round_robin') return members
    const last = members.findIndex(({ provider }) => provider.id === this.turns.get(key))
    return [...members.slice(last + 1), ...members.slice(0, last + 1)]
  }

  private async arrangements(): Promise<Arrangements> {
    const saved = await readSetting(this.db, SETTINGS.aiRoutes)
    return saved === null ? {} : arrangementsSchema.parse(JSON.parse(saved))
  }

  private async find(id: string): Promise<Provider> {
    const provider = (await this.list()).find((one) => one.id === id)
    if (!provider) throw notFound('供应商')
    return provider
  }

  /** 没有重新填密钥，就用存着的那一把。它只能发给原来的地址。 */
  private async endpointOf({ id, url, key }: TypedEndpoint): Promise<Endpoint> {
    if (key) return { url, key }
    const saved = id ? (await this.saving.add(() => this.keys()))[id] : null
    if (!saved) throw new ApiError('invalid', '请填密钥')
    if (saved.url !== url) throw new ApiError('invalid', '换了接口地址，要重新填密钥')
    return saved
  }

  private async keys(): Promise<Keys> {
    return (await this.secrets.read('providers', keysSchema)) ?? {}
  }

  /** 换一把，或者删掉。0.4 留下来的那一把跟着去掉：它已经在哪一家的名下了。 */
  private async saveKey(id: string, endpoint: Endpoint | null): Promise<Keys> {
    const keys = await this.keys()
    if (endpoint) keys[id] = endpoint
    else delete keys[id]
    await this.secrets.write('providers', keys)
    await this.secrets.write('ai', null)
    return keys
  }
}
