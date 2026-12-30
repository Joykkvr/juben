import type { FeishuReady, Topic, TopicScript } from '@juben/contract'
import { DEFAULT_TARGET_SECONDS, plainDoc } from '@juben/script'
import type { AiSettings } from '../ai/settings.ts'
import { MAX_STORY_LENGTH } from '../ai/writer.ts'
import type { Writer } from '../ai/writer.ts'
import type { Collab } from '../collab/collab.ts'
import type { User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError } from '../errors.ts'
import { Queue } from '../queue.ts'
import { createScript, MAX_TITLE_LENGTH, shorten } from '../scripts/create.ts'
import { lacksShots, liveScript } from '../scripts/routes.ts'
import type { FeishuClient } from './client.ts'
import type { FeishuSettings } from './settings.ts'
import { readTopics } from './table.ts'
import type { TopicRow } from './table.ts'

/** 这么久以内读过，就不再问飞书。 */
const FRESH_MS = 60_000

interface TopicsOptions {
  db: Db
  collab: Collab
  settings: FeishuSettings
  client: FeishuClient
  ai: AiSettings
  writer: Writer
}

interface How {
  segments: number
  /** 没说就用先选好的模型。 */
  model?: string | undefined
}

/** 热点机器人在飞书里选的题：列出来，勾上就建剧本，让 AI 接着写。 */
export class Topics {
  private readonly db: Db
  private readonly collab: Collab
  private readonly settings: FeishuSettings
  private readonly client: FeishuClient
  private readonly ai: AiSettings
  private readonly writer: Writer
  /** 正在读的那一次，几个人同时要也只读一次。 */
  private reading: Promise<TopicRow[]> | null = null
  /** 最近读成的那一次。后来没读成也留着，已经打开的人照样能写。 */
  private last: { at: number; rows: TopicRow[] } | null = null
  /** 一条一条来，两个人同时勾同一条，才不会写两遍。 */
  private readonly starting = new Queue()

  constructor({ db, collab, settings, client, ai, writer }: TopicsOptions) {
    this.db = db
    this.collab = collab
    this.settings = settings
    this.client = client
    this.ai = ai
    this.writer = writer
  }

  async state(): Promise<FeishuReady> {
    const [isOn, table, ai] = await Promise.all([this.settings.isOn(), this.settings.connection(), this.ai.choices()])
    const lacking = ai.isReady ? null : 'ai'
    return { isOn, missing: table ? lacking : 'table' }
  }

  async list(): Promise<Topic[]> {
    const rows = await this.read((at) => Date.now() - at < FRESH_MS)
    const scripts = await this.scriptsOf(rows.map(({ id }) => id))
    return rows.map((row) => ({ ...row, script: scripts.get(row.id) ?? null }))
  }

  /** 每条建一份剧本，让 AI 开始写；没写成的接着用原来那份。写过的、正在写的跳过。返回哪几份开始写了。 */
  async write(user: User, projectId: string, ids: string[], how: How): Promise<string[]> {
    const model = await this.ai.pick(how.model)
    const rows = await this.find(ids)
    const long = rows.find(({ text }) => text.length > MAX_STORY_LENGTH)
    if (long) throw new ApiError('invalid', `「${long.title}」超过 2 万字，AI 写不了，请不要勾它`)
    const started: string[] = []
    for (const row of rows) {
      const id = await this.starting.add(() => this.start(user, projectId, row, { ...how, model }))
      if (id) started.push(id)
    }
    return started
  }

  /** 每次存过设置都要叫它：表格可能换了，以前读到的不能再用。正在读的那一次，读回来也不留。 */
  forget(): void {
    this.reading = null
    this.last = null
  }

  /** 最近读成的那一次还能用就用它，不能用再去读。 */
  private async read(isUsable: (at: number, rows: TopicRow[]) => boolean): Promise<TopicRow[]> {
    const [isOn, connection] = await Promise.all([this.settings.isOn(), this.settings.connection()])
    if (!connection) throw new ApiError('invalid', '还没有填飞书表格，请管理员到「设置」的「插件」里填好')
    if (!isOn) throw new ApiError('invalid', '「飞书选题」关着，请管理员到「设置」的「插件」里打开')
    if (this.last && isUsable(this.last.at, this.last.rows)) return this.last.rows
    if (this.reading) return this.reading
    const at = Date.now()
    const reading = readTopics(this.client, connection)
    this.reading = reading
    try {
      const rows = await reading
      if (this.reading === reading) this.last = { at, rows }
      return rows
    } finally {
      if (this.reading === reading) this.reading = null
    }
  }

  /** 勾上的那几条，以最近读成的为准。里面找不到，或者主机重新启动过，才重新读一次。 */
  private async find(ids: string[]): Promise<TopicRow[]> {
    const pick = (rows: TopicRow[]) => ids.flatMap((id) => rows.find((row) => row.id === id) ?? [])
    const found = pick(await this.read((_at, rows) => pick(rows).length === ids.length))
    if (found.length === ids.length) return found
    throw new ApiError('conflict', '有的选题在飞书里找不到了，请重新打开「飞书选题」再选')
  }

  private async start(user: User, projectId: string, row: TopicRow, how: How): Promise<string | null> {
    const script = (await this.scriptsOf([row.id])).get(row.id)
    if (script && script.state !== 'unfinished') return null
    const { id } =
      script ??
      (await createScript(this.db, user, {
        projectId,
        title: shorten(row.title, MAX_TITLE_LENGTH),
        defaultTarget: DEFAULT_TARGET_SECONDS,
        doc: plainDoc(row.text),
        sourceKey: row.id,
      }))
    return this.writer.start(user, id, { ...how, note: '', source: 'topic' }).catch((error: unknown) => {
      // 一次勾了好几条，要说清楚是哪一条。
      if (!(error instanceof ApiError)) throw error
      throw new ApiError(error.code, `「${row.title}」没有开始写：${error.message}`)
    })
  }

  /** 这几条写成了哪份剧本，回收站里的不算。 */
  private async scriptsOf(ids: string[]): Promise<Map<string, TopicScript>> {
    const ai = this.collab.aiNow()
    const scripts = await this.db.script.findMany({
      where: { sourceKey: { in: ids }, ...liveScript },
      orderBy: { createdAt: 'asc' },
      select: { id: true, title: true, sourceKey: true, shotCount: true, status: true },
    })
    const stateOf = (script: (typeof scripts)[number]): TopicScript['state'] => {
      if (ai(script.id).state === 'writing') return 'writing'
      return lacksShots(script) ? 'unfinished' : 'written'
    }
    const found = new Map<string, TopicScript>()
    for (const id of ids) {
      const own = scripts
        .filter(({ sourceKey }) => sourceKey === id)
        .map((script) => ({ id: script.id, title: script.title, state: stateOf(script) }))
      const first = (state: TopicScript['state']) => own.find((script) => script.state === state)
      // 有好几份时，给最早写成的；都没写成就给最后建的，前面的可能有人接着写了文案。
      const script = first('written') ?? first('writing') ?? own.at(-1)
      if (script) found.set(id, script)
    }
    return found
  }
}
