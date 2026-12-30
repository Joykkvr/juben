import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import { ApiError } from '../errors.ts'
import { parseJson, quoted } from '../outside.ts'

/** 用同一种格式（OpenAI 的 chat/completions）的接口都能接。 */
export interface Endpoint {
  /** 到 /v1 为止，后面不带斜杠。 */
  url: string
  key: string
}
export interface Connection extends Endpoint {
  model: string
  /** 哪一家。几家都没写成时，用来说清楚各是什么原因。 */
  name?: string
}

export interface Message {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** 各种情况下等多久，测试时调短。 */
export interface Patience {
  /** 连不上、太忙时，隔这么久再试。有几个就再试几次。 */
  retryMs: readonly number[]
  /** 这么久没有新内容就放弃。 */
  silenceMs: number
  /** 写一份最多这么久，包括重试和改一次。 */
  totalMs: number
  /** 填接口时试着问一句，最多等这么久。会思考的模型要想一会儿才开口。 */
  tryMs: number
  /** 列出模型最多等这么久。 */
  listMs: number
}
export const PATIENCE: Patience = {
  retryMs: [2_000, 8_000],
  silenceMs: 3 * 60_000,
  totalMs: 10 * 60_000,
  tryMs: 60_000,
  listMs: 10_000,
}

type AiFailure =
  | 'unreachable'
  | 'busy'
  | 'key'
  | 'balance'
  | 'missing'
  | 'refused'
  | 'format'
  | 'cut'
  | 'dropped'
  | 'silent'
  | 'slow'
  | 'stopped'

/** 没写成的原因。message 可以直接给用户看；日志里只写 kind，因为原话里可能带着剧本内容。 */
export class AiError extends ApiError {
  readonly kind: AiFailure
  /** 接口回答的状态码。不是接口说不行的就没有。 */
  readonly status: number | undefined
  /** 已经写了一些才没写成。写的那些也要花钱，但是不知道多少。 */
  hasStarted = false

  constructor(kind: AiFailure, message: string, status?: number) {
    super('invalid', message)
    this.kind = kind
    this.status = status
  }
}

const silent = () => new AiError('silent', 'AI 接口一直没有反应，可以再试一次')
export const tooLong = () => new AiError('format', 'AI 接口交回来的内容太长了，没有放进剧本')
const notAi = () => new AiError('format', '这个地址回答的不是 AI 接口的格式，请管理员检查接口地址')
const stopped = ({ reason }: AbortSignal) =>
  (reason as Error).name === 'TimeoutError'
    ? new AiError('slow', 'AI 写了太久还没写完，先停下了。可以再试一次')
    : new AiError('stopped', '主机正在退出，没有写完。可以再试一次')

/** 请求没送到，或者对方没回答就断开了。 */
function unreachable(error: unknown): AiError {
  const code = String((error as { cause?: { code?: unknown } }).cause?.code)
  const why = /^(ENOTFOUND|EAI_AGAIN)$/.test(code)
    ? '：找不到这个地址'
    : code === 'ECONNREFUSED'
      ? '：那台电脑上没有打开它'
      : /CERT|SIGN|ALTNAME|SSL|TLS/.test(code)
        ? '：对方的安全证书有问题'
        : ''
  return new AiError('unreachable', `连不上 AI 接口${why}。可以再试一次`)
}

const reasonSchema = z.union([
  z.object({ error: z.object({ message: z.string() }) }).transform(({ error }) => error.message),
  z.object({ error: z.string() }).transform(({ error }) => error),
  z.object({ message: z.string() }).transform(({ message }) => message),
  z.object({ detail: z.string() }).transform(({ detail }) => detail),
])

/** 接口的原话，没有说就是空的。 */
const reasonIn = (body: unknown, key: string): string => quoted(reasonSchema.safeParse(body).data ?? '', key)

type Bytes = AsyncIterable<Uint8Array>

async function readText(stream: Bytes): Promise<string> {
  const decoder = new TextDecoder()
  let text = ''
  for await (const chunk of stream) text += decoder.decode(chunk, { stream: true })
  return text + decoder.decode()
}

const fieldsSchema = z.record(z.string(), z.unknown()).catch({})

/** 接口给的错误代号。有的放在 error 里，有的放在外面。 */
function codesIn(body: unknown): string {
  const outer = fieldsSchema.parse(body)
  const inner = fieldsSchema.parse(outer.error)
  return [inner.code, inner.type, outer.code, outer.type].filter((code) => typeof code === 'string').join(' ')
}

/** 各家说欠费了的说法。状态码靠不住：402、403、429、400 都有，还有回答 200 的。 */
const UNPAID =
  /insufficient[_ ](user[_ ])?(quota|balance|funds|credits?)|balance .{0,20}(insufficient|too low)|overdue|arrear|余额不足|额度不足|欠费/i

/** 接口说不行。 */
function refusal(status: number, body: unknown, key: string): AiError {
  const reason = reasonIn(body, key)
  const says = reason && `（接口说：${reason}）`
  const because = (kind: AiFailure, message: string) => new AiError(kind, message, status)
  if (status === 402 || UNPAID.test(`${codesIn(body)} ${reason}`)) {
    return because('balance', `AI 接口的账号欠费了，请管理员去充值${says}`)
  }
  if (status === 401 || status === 403) return because('key', `AI 接口不认这把密钥，请管理员重新填${says}`)
  const kind = status === 404 ? 'missing' : status === 429 || status >= 500 ? 'busy' : 'refused'
  if (reason) return because(kind, `AI 接口说：${reason}`)
  if (status < 400) return because(kind, 'AI 接口说：出错了')
  if (status === 429) return because(kind, 'AI 接口太忙了，过一会儿再试')
  if (status >= 500) return because(kind, `AI 接口出错了（${status}），过一会儿再试`)
  if (status === 404) return because(kind, '这个地址上没有 AI 接口，请管理员检查接口地址')
  return because(kind, `AI 接口不接受这次请求（${status}）`)
}

/** 一次最多收这么多。正常的一份连思考过程也就几 MB，再多就是对方出了毛病。 */
const MAX_BYTES = 64 * 1024 * 1024
/** 要的都收到了，再等对方自己收尾，最多这么久。抢着断开的话，Atelier 网关会当成没写完，花费记成 0。 */
const PARTING_MS = 1_000

interface Limits {
  signal: AbortSignal
  silenceMs: number
}

/**
 * 发一次请求，边收边交给 read。一直没有新内容、外面叫停，都马上断开；read 看够了，等对方收尾再断开。
 * 不管怎么没成，抛出来的都是 AiError，里面没有密钥。
 */
async function send<T>(
  { url, key }: Endpoint,
  path: string,
  body: object | null,
  { signal, silenceMs }: Limits,
  read: (stream: Bytes) => Promise<T>,
): Promise<T> {
  const hangUp = new AbortController()
  let isSilent = false
  const timer = setTimeout(() => {
    isSilent = true
    hangUp.abort()
  }, silenceMs)
  let isConnected = false
  try {
    const response = await fetch(url + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${key}`, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      // 不跟着跳转走，免得把密钥带到别的地址。
      redirect: 'manual',
      signal: AbortSignal.any([signal, hangUp.signal]),
    })
    isConnected = true
    timer.refresh()
    const stream = (async function* () {
      let total = 0
      for await (const chunk of response.body ?? []) {
        timer.refresh()
        total += chunk.length
        if (total > MAX_BYTES) throw tooLong()
        yield chunk
      }
    })()
    const { status } = response
    if (status >= 300 && status < 400) {
      throw new AiError('refused', '这个地址会跳转到别处，请管理员填跳转以后的地址')
    }
    if (!response.ok) throw refusal(status, parseJson(await readText(stream).catch(() => '')), key)
    try {
      // read 看够了就不看了，连接先留着。
      return await read({ [Symbol.asyncIterator]: () => ({ next: () => stream.next() }) })
    } finally {
      const parting = setTimeout(() => hangUp.abort(), PARTING_MS)
      await readText(stream).catch(() => '')
      clearTimeout(parting)
    }
  } catch (error) {
    if (signal.aborted) throw stopped(signal)
    if (isSilent) throw silent()
    if (error instanceof AiError) throw error
    throw isConnected ? new AiError('dropped', 'AI 写到一半断线了，可以再试一次') : unreachable(error)
  } finally {
    clearTimeout(timer)
    hangUp.abort()
  }
}

/** 用了多少 tokens：问的和答的。 */
export interface Tokens {
  input: number
  output: number
}
const count = z.int().min(0)
const tokensSchema = z
  .union([
    z
      .object({ prompt_tokens: count, completion_tokens: count })
      .transform((said): Tokens => ({ input: said.prompt_tokens, output: said.completion_tokens })),
    z
      .object({ input_tokens: count, output_tokens: count })
      .transform((said): Tokens => ({ input: said.input_tokens, output: said.output_tokens })),
  ])
  .nullish()
  // 报得不对就当没有报，不影响写。
  .catch(null)

const saidSchema = z.object({ content: z.string().nullish() }).nullish()
const chunkSchema = z.object({
  error: z.unknown().optional(),
  choices: z
    .array(
      z.object({ delta: saidSchema, message: saidSchema, finish_reason: z.string().nullish(), usage: tokensSchema }),
    )
    .nullish(),
  usage: tokensSchema,
})

/** 这一段里写了什么。在思考、还没写时是空的；只报用量之类、不是回答的，是 null。 */
function saidIn(json: string, key: string, onTokens: (tokens: Tokens) => void): string | null {
  const { data: chunk } = chunkSchema.safeParse(parseJson(json))
  if (!chunk) throw notAi()
  if (chunk.error) throw refusal(200, chunk, key)
  const choice = chunk.choices?.[0]
  const tokens = chunk.usage ?? choice?.usage
  if (tokens) onTokens(tokens)
  if (!choice) return null
  if (choice.finish_reason === 'length') {
    throw new AiError('cut', '这个模型一次写不了这么长。少写几格，或者换个模型')
  }
  if (choice.finish_reason === 'content_filter' || choice.finish_reason === 'sensitive') {
    throw new AiError('refused', 'AI 接口觉得内容不合适，没有写完。改一改小故事再试')
  }
  return (choice.delta ?? choice.message)?.content ?? ''
}

/** 一段一段读出回答。边写边收的每行是一段 JSON，前面有 data；有的接口不会，一次交回整段 JSON。 */
export async function* readAnswer(
  stream: Bytes,
  key: string,
  onTokens: (tokens: Tokens) => void = () => {},
): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let rest = ''
  /** 是不是一次交回整段。还没收到字之前不知道。 */
  let isWhole: boolean | null = null
  let isAnswered = false
  const read = function* (line: string) {
    const json = line.startsWith('data:') ? line.slice('data:'.length).trim() : ''
    const said = json && json !== '[DONE]' ? saidIn(json, key, onTokens) : null
    if (said === null) return
    isAnswered = true
    yield said
  }
  for await (const chunk of stream) {
    const text = decoder.decode(chunk, { stream: true })
    rest += text
    if (/\S/.test(text)) isWhole ??= rest.trimStart().startsWith('{')
    // 只看新来的有没有换行，一行特别长时才不会越来越慢。
    if (isWhole !== false || !/[\r\n]/.test(text)) continue
    const lines = rest.split(/\r\n|\r|\n/)
    // 最后一行可能还没收完。
    rest = lines.pop()!
    for (const line of lines) {
      // 说完了。有的接口说完以后不关连接，或者直接断掉，都不用再等。
      if (isAnswered && /^data:\s*\[DONE\]/.test(line)) return
      yield* read(line)
    }
  }
  rest += decoder.decode()
  yield* read(isWhole ? `data:${rest}` : rest)
  if (!isAnswered) throw notAi()
}

const question = (model: string, messages: Message[]) => ({ model, messages, stream: true })
const CHAT = '/chat/completions'

export interface Said {
  answer: string
  /** 接口没有说用了多少时是 null。 */
  tokens: Tokens | null
}

/** 不认「报告用量」这一项的接口。试出来以后就不再带。 */
const untold = new Set<string>()

/** 问一家，不再试。 */
async function askOne({ model, url, key }: Connection, messages: Message[], limits: Limits): Promise<Said> {
  const to = { url, key }
  const said: Said = { answer: '', tokens: null }
  let hasStarted = false
  const read = async (stream: Bytes) => {
    for await (const text of readAnswer(stream, key, (tokens) => (said.tokens = tokens))) {
      hasStarted = true
      said.answer += text
    }
  }
  const ask = (body: object) =>
    send(to, CHAT, body, limits, read).catch((error: unknown) => {
      if (error instanceof AiError) error.hasStarted = hasStarted
      throw error
    })
  const body = question(model, messages)
  const isTelling = !untold.has(url)
  try {
    await ask(isTelling ? { ...body, stream_options: { include_usage: true } } : body)
  } catch (error) {
    const isUnclear = error instanceof AiError && error.kind === 'refused' && [400, 422].includes(error.status ?? 0)
    if (!isTelling || !isUnclear) throw error
    // 也可能是别的不对。那样不带也一样不行，说的就是真正的原因。
    await ask(body)
    untold.add(url)
  }
  return said
}

/** 这几种错换一家可能就行。内容不合适、写不了那么长的，换哪家都一样。 */
const ELSEWHERE: ReadonlySet<AiFailure> = new Set([
  'unreachable',
  'busy',
  'dropped',
  'key',
  'balance',
  'missing',
  'format',
])
/** 这几种错过一会儿可能就好。 */
const PASSING: ReadonlySet<AiFailure> = new Set(['unreachable', 'busy', 'dropped'])

/** 几家都没写成，把每家的原因都说出来。 */
function giveUp(problems: ReadonlyMap<Connection, AiError>): AiError {
  const all = [...problems]
  const [, last] = all.at(-1)!
  if (all.length === 1) return last
  const reasons = all.map(([{ name }, { message }]) => `${name}：${message}`)
  return new AiError(last.kind, `${all.length} 家都没有写成。${reasons.join('；')}`)
}

interface ChatOptions<C> {
  patience: Patience
  signal: AbortSignal
  /** 要去问这一家了。 */
  onAsk?: (connection: C) => void
  /** 这一家不行，要换别家了。 */
  onFailure?: (connection: C, error: AiError) => void
}

/**
 * 让 AI 写，返回写的全部内容。一个字都没收到时马上换下一家，都不行就过一会儿从头再试；
 * 收到过就不再试，免得重复花钱。
 */
export async function chat<C extends Connection>(
  connections: readonly C[],
  messages: Message[],
  { patience, signal, onAsk, onFailure }: ChatOptions<C>,
): Promise<Said & { by: C }> {
  const problems = new Map<Connection, AiError>()
  let left = connections
  for (const delay of [...patience.retryMs, null]) {
    for (const connection of left) {
      onAsk?.(connection)
      try {
        const said = await askOne(connection, messages, { signal, silenceMs: patience.silenceMs })
        return { ...said, by: connection }
      } catch (error) {
        if (!(error instanceof AiError) || error.hasStarted || !ELSEWHERE.has(error.kind)) throw error
        problems.set(connection, error)
        onFailure?.(connection, error)
      }
    }
    left = left.filter((connection) => PASSING.has(problems.get(connection)!.kind))
    if (delay === null || left.length === 0) break
    await wait(delay, undefined, { signal }).catch(() => {
      throw stopped(signal)
    })
  }
  throw giveUp(problems)
}

/** 填接口时用的短请求，不再试。到时间还没有结果，就是没有反应。 */
const briefly = <T>(ms: number, work: (limits: Limits) => Promise<T>): Promise<T> =>
  work({ signal: AbortSignal.timeout(ms), silenceMs: ms }).catch((error: AiError) => {
    throw error.kind === 'slow' ? silent() : error
  })

/** 试着问一句。收到第一段回答就算通了，后面的不要。返回等了多少毫秒。 */
export const tryOut = async ({ model, url, key }: Connection, { tryMs }: Patience): Promise<number> => {
  const messages: Message[] = [{ role: 'user', content: '只回答一个字：好' }]
  const startedAt = performance.now()
  return briefly(tryMs, (limits) =>
    send({ url, key }, CHAT, question(model, messages), limits, async (stream) => {
      await readAnswer(stream, key).next()
      return Math.round(performance.now() - startedAt)
    }),
  )
}

const modelsSchema = z.object({ data: z.array(z.object({ id: z.string().optional() })) })

export const listModels = (to: Endpoint, { listMs }: Patience): Promise<string[]> =>
  briefly(listMs, (limits) =>
    send(to, '/models', null, limits, async (stream) => {
      const { data: list } = modelsSchema.safeParse(parseJson(await readText(stream)))
      if (!list) throw notAi()
      return [...new Set(list.data.flatMap(({ id }) => id || []))]
    }),
  )
