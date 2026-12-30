import { AI_AT_ONCE } from '@juben/contract'
import type { AiState } from '@juben/contract'
import { isWritten, partsOf, readScriptDoc, textOf } from '@juben/script'
import type { JSONContent, PMNode, Storyboard } from '@juben/script'
import type { Collab } from '../collab/collab.ts'
import type { Script, User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError } from '../errors.ts'
import { Queue } from '../queue.ts'
import { createScript, nextEdition, withoutEdition, withoutIds } from '../scripts/create.ts'
import { lockedError, requireScript } from '../scripts/routes.ts'
import { AiError, chat, tooLong } from './client.ts'
import type { Connection, Message, Patience } from './client.ts'
import { toCorrection, toMessages } from './prompt.ts'
import type { Task } from './prompt.ts'
import { answerOnly, readReply } from './reply.ts'
import type { AiSettings } from './settings.ts'

export const MAX_STORY_LENGTH = 20_000
/** 写满 6 格也用不了这么多字。再多就是接口出了毛病，放进去会把主机的内存撑满。 */
const MAX_ANSWER_LENGTH = 200_000

interface WriterOptions {
  db: Db
  collab: Collab
  settings: AiSettings
  patience: Patience
}

/** 让 AI 按剧本开头的小故事写分镜和发布文案。一般要写两三分钟，在主机上做，页面关了也照样写完。 */
export class Writer {
  private readonly db: Db
  private readonly collab: Collab
  private readonly settings: AiSettings
  private readonly patience: Patience
  private readonly quit = new AbortController()
  private readonly jobs = new Set<Promise<void>>()
  /** 另建的一份一份来，名字才不会重复。 */
  private readonly creating = new Queue()
  private free = AI_AT_ONCE
  private readonly line: (() => void)[] = []

  constructor({ db, collab, settings, patience }: WriterOptions) {
    this.db = db
    this.collab = collab
    this.settings = settings
    this.patience = patience
  }

  /** 开始写，马上返回写在哪份剧本里。已经写过的不动它，另建一份来写。 */
  async start(user: User, scriptId: string, { segments, note }: { segments: number; note: string }): Promise<string> {
    const script = await requireScript(this.db, scriptId)
    if (script.status === 'approved') throw lockedError('让 AI 写分镜')
    this.assertFree(scriptId)
    const connection = await this.settings.require()
    const doc = readScriptDoc(await this.collab.read(scriptId))
    const nodes = partsOf(doc).story
    const story = textOf(nodes)
    if (!story) throw new ApiError('invalid', '没有找到小故事。先把它写在剧本开头，再让 AI 写分镜')
    if (story.length > MAX_STORY_LENGTH) {
      throw new ApiError('invalid', '第一格前面的文字最多 2 万字，现在太长了')
    }
    const guide = await this.settings.guide()
    const { id, defaultTarget } = isWritten(doc) ? await this.another(user, script, nodes) : script
    // 从这里核对到记下「正在写」，中间没有等待，几个人同时点也只写一次。
    this.assertFree(id)
    const title = withoutEdition(script.title)
    const task = { guide, title, story, note, segments, target: defaultTarget, today: new Date() }
    const job = this.write(id, user, connection, task)
      .catch((error: unknown) => console.error(`[AI 写分镜 ${id}]`, error))
      .finally(() => this.jobs.delete(job))
    this.jobs.add(job)
    return id
  }

  /** 不再写新的，正在写的和排队的马上停。 */
  async close(): Promise<void> {
    this.quit.abort()
    await Promise.all(this.jobs)
  }

  private assertFree(scriptId: string): void {
    if (this.quit.signal.aborted) throw new ApiError('conflict', '主机正在退出，请重新打开以后再写')
    const ai = this.collab.aiOf(scriptId)
    if (ai.state === 'writing') throw new ApiError('conflict', `${ai.by}已经让 AI 在写了，等写好再说`)
  }

  /** 同一个故事另建一份，只带小故事过去。 */
  private another(user: User, source: Script, story: PMNode[]): Promise<Script> {
    return this.creating.add(async () => {
      const content = story.map((node) => node.toJSON() as JSONContent)
      return createScript(this.db, user, {
        projectId: source.projectId,
        title: await nextEdition(this.db, source),
        defaultTarget: source.defaultTarget,
        doc: withoutIds({ type: 'doc', content }),
        sourceKey: source.sourceKey,
      })
    })
  }

  /** 从排队到放进剧本。 */
  private async write(id: string, { id: userId, name }: User, connection: Connection, task: Task): Promise<void> {
    await this.collab.setAi(id, { state: 'writing', by: name })
    await this.turn()
    const startedAt = Date.now()
    const log = (what: string, ...more: unknown[]) => {
      const seconds = Math.round((Date.now() - startedAt) / 1000)
      console.log(`[AI 写分镜 ${id}] ${what}，用了 ${seconds} 秒`, ...more)
    }
    let end: AiState
    try {
      // 排队的时候可能批准了、删除了，就不用花钱去问了。
      await this.collab.assertCanAdd(id, userId)
      const signal = AbortSignal.any([this.quit.signal, AbortSignal.timeout(this.patience.totalMs)])
      const storyboard = await this.ask(connection, task, signal, (problem) => log(`写得不对（${problem}）`))
      end = { state: 'idle', first: await this.collab.addStoryboard(id, userId, storyboard) }
      log('写好了')
    } catch (error) {
      // 原话里可能带着剧本内容，日志里只写是哪一类。
      if (error instanceof ApiError) log(`没写成（${error instanceof AiError ? error.kind : error.code}）`)
      else log('没写成', error)
      const reason = error instanceof ApiError ? error.message : '主机出错了，AI 写的没有放进剧本。可以再试一次'
      end = { state: 'failed', reason, at: new Date().toISOString() }
    } finally {
      this.next()
    }
    await this.collab.setAi(id, end)
  }

  /** 问 AI，写得不对就让它改一次。 */
  private async ask(
    connection: Connection,
    task: Task,
    signal: AbortSignal,
    onProblem: (problem: string) => void,
  ): Promise<Storyboard> {
    const messages = toMessages(task)
    let correction: Message[] = []
    for (let times = 0; times < 2; times += 1) {
      const answer = await chat(connection, [...messages, ...correction], { patience: this.patience, signal })
      if (answerOnly(answer).length > MAX_ANSWER_LENGTH) throw tooLong()
      const result = readReply(answer, task.segments)
      if ('storyboard' in result) return result.storyboard
      onProblem(result.problem)
      correction = toCorrection(answer, result.problem)
    }
    throw new AiError('format', 'AI 写得不完整，没有放进剧本。可以再试一次，或者换个模型')
  }

  /** 轮到了才返回。 */
  private async turn(): Promise<void> {
    if (this.free > 0) this.free -= 1
    else await new Promise<void>((done) => this.line.push(done))
  }

  private next(): void {
    const next = this.line.shift()
    if (next) next()
    else this.free += 1
  }
}
