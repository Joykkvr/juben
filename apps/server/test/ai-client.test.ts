import type { ServerResponse } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import { describe, expect, it, vi } from 'vitest'
import { AiError, chat, listModels, PATIENCE, readAnswer, tryOut } from '../src/ai/client.ts'
import type { Patience } from '../src/ai/client.ts'
import { hangsUp, keepsSilent, piece, refuses, reports, says, startFakeAi, uses } from './fake-ai.ts'
import type { Answer } from './fake-ai.ts'
import { later } from './temporary.ts'

const KEY = 'sk-test-1234567890'
const quick: Patience = { retryMs: [5, 10], silenceMs: 150, totalMs: 5_000, tryMs: 1_000, listMs: 1_000 }
const never = new AbortController().signal

async function ask(answers: Answer[], patience = quick, signal = never) {
  const ai = await startFakeAi(...answers)
  later(ai.close)
  const messages = [{ role: 'user' as const, content: '写分镜' }]
  const said = chat([{ url: ai.url, key: KEY, model: '某个模型' }], messages, { patience, signal })
  const answer = said.then((result) => result.answer)
  const failure = () =>
    answer.then(
      () => null,
      (error: unknown) => error as AiError,
    )
  return { ai, said, answer, failure }
}
const reason = (message: string) => ({ error: { message, type: 'x', code: 1 } })

describe('正常回答', () => {
  it('把一段段内容接起来，请求里只有模型、要说的话、边写边收和报告用量', async () => {
    const { ai, answer } = await ask([says('小兔子', '在拆', '快递')])
    expect(await answer).toBe('小兔子在拆快递')
    expect(ai.asked).toEqual([
      {
        path: '/v1/chat/completions',
        authorization: `Bearer ${KEY}`,
        body: {
          model: '某个模型',
          messages: [{ role: 'user', content: '写分镜' }],
          stream: true,
          stream_options: { include_usage: true },
        },
        isClosed: true,
      },
    ])
  })

  const read = async (chunks: Uint8Array[]) => {
    const pieces: string[] = []
    // eslint-disable-next-line @typescript-eslint/require-await
    const stream = (async function* () {
      yield* chunks
    })()
    for await (const text of readAnswer(stream, KEY)) pieces.push(text)
    return pieces.join('')
  }

  it('在任意一个字节断开都读得对：有换行符、有思考过程、有占位的空行', async () => {
    const text = [
      ': 保持连接\r\n\r\n',
      piece({ role: 'assistant', content: null, reasoning_content: '想一想' }).replaceAll('\n', '\r\n'),
      'event: message\nid: 1\n',
      piece({ content: '小兔子🐰' }),
      'data:{"choices":[]}\n\n',
      piece({ content: '\n{"a":1}' }).replaceAll('\n', '\r\n'),
      piece({}, 'stop'),
      'data: [DONE]',
    ].join('')
    const bytes = new TextEncoder().encode(text)
    for (let at = 0; at <= bytes.length; at += 1) {
      expect(await read([bytes.slice(0, at), bytes.slice(at)]), `第 ${at} 个字节`).toBe('小兔子🐰\n{"a":1}')
    }
    expect(await read(Array.from(bytes, (byte) => Uint8Array.of(byte)))).toBe('小兔子🐰\n{"a":1}')
  })

  it('接口不会边写边收，一次交回整段也行', async () => {
    const whole = { choices: [{ message: { role: 'assistant', content: '写好了' }, finish_reason: 'stop' }] }
    const { answer } = await ask([refuses(200, whole)])
    expect(await answer).toBe('写好了')
    const pretty = new TextEncoder().encode(`\n${JSON.stringify(whole, null, 2)}\n`)
    expect(await read([pretty.slice(0, 40), pretty.slice(40)])).toBe('写好了')
  })

  it.each([
    ['不关连接', () => {}],
    ['直接断掉', (response: ServerResponse) => void setTimeout(() => response.destroy(), 20)],
  ])('说完以后%s，写的一个字都不丢，也不会一直等', async (_, after) => {
    const { ai, answer } = await ask(
      [
        (response) => {
          response.writeHead(200, { 'content-type': 'text/event-stream' })
          response.write(`${piece({ content: '写好了' })}${piece({}, 'stop')}data: [DONE]\n\n`)
          after(response)
        },
      ],
      { ...quick, silenceMs: 60_000 },
    )
    expect(await answer).toBe('写好了')
    await vi.waitFor(() => expect(ai.asked[0]!.isClosed).toBe(true))
  })

  it('说完以后等对方自己收尾：抢着断开的话，Atelier 网关会当成没写完，花费记成 0', async () => {
    /** 每次是不是对方自己收尾的。 */
    const ends: boolean[] = []
    const closesLate =
      (finish: string): Answer =>
      async (response) => {
        response.on('close', () => ends.push(response.writableFinished))
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.write(`${piece({ content: '好' })}${piece({}, finish)}`)
        await wait(20)
        response.write('data: {"choices":[],"usage":{"prompt_tokens":1}}\n\ndata: [DONE]\n\n')
        await wait(20)
        response.end()
      }
    const { ai, answer } = await ask([closesLate('stop')])
    expect(await answer).toBe('好')
    ai.next(closesLate('stop'), closesLate('length'))
    const to = { url: ai.url, key: KEY, model: 'm' }
    await tryOut(to, quick)
    await expect(chat([to], [], { patience: quick, signal: never })).rejects.toMatchObject({ kind: 'cut' })
    await vi.waitFor(() => expect(ends).toEqual([true, true, true]))
  })
})

describe('再试一次', () => {
  it('太忙、出错、连接断掉，一个字都没收到时再试两次', async () => {
    const { ai, answer } = await ask([refuses(429, reason('太忙')), hangsUp, says('好了')])
    expect(await answer).toBe('好了')
    expect(ai.asked).toHaveLength(3)
  })

  it('三次都不行就放弃，说接口给的原因', async () => {
    const { ai, failure } = await ask([refuses(503), refuses(500), refuses(429, reason('这个月的额度用完了'))])
    expect(await failure()).toMatchObject({ kind: 'busy', message: 'AI 接口说：这个月的额度用完了' })
    expect(ai.asked).toHaveLength(3)
  })

  it('没有说原因的，也说得清楚', async () => {
    const busy = await ask([refuses(429), refuses(429), refuses(429)])
    expect((await busy.failure())!.message).toBe('AI 接口太忙了，过一会儿再试')
    const broken = await ask([refuses(502, '<html>'), refuses(502, '<html>'), refuses(502, '<html>502</html>')])
    expect((await broken.failure())!.message).toBe('AI 接口出错了（502），过一会儿再试')
  })

  it('收到过内容以后断线，不再试，免得重复花钱', async () => {
    const { ai, failure } = await ask([
      (response) => {
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.write(piece({ content: '写了一半' }))
        setTimeout(() => response.destroy(), 20)
      },
    ])
    expect(await failure()).toMatchObject({ kind: 'dropped', message: 'AI 写到一半断线了，可以再试一次' })
    expect(ai.asked).toHaveLength(1)
  })

  it('连不上时说明原因', async () => {
    const ai = await startFakeAi()
    await ai.close()
    const failure = () =>
      chat([{ url: ai.url, key: KEY, model: 'm' }], [], { patience: quick, signal: never }).catch(
        (error: unknown) => error,
      )
    expect(await failure()).toMatchObject({
      kind: 'unreachable',
      message: '连不上 AI 接口：那台电脑上没有打开它。可以再试一次',
    })
    // 找不到的地址要等系统去问，各台电脑不一样，这里直接造出那种错误。
    for (const [code, why] of [
      ['ENOTFOUND', '：找不到这个地址'],
      ['CERT_HAS_EXPIRED', '：对方的安全证书有问题'],
      ['ECONNRESET', ''],
    ]) {
      const cause = Object.assign(new Error(`${KEY} 不该出现`), { code })
      const spy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed', { cause }))
      later(() => spy.mockRestore())
      expect(await failure()).toMatchObject({ message: `连不上 AI 接口${why}。可以再试一次` })
    }
  })
})

describe('不用再试的错', () => {
  it.each([
    [401, reason('Invalid token'), 'key', 'AI 接口不认这把密钥，请管理员重新填（接口说：Invalid token）'],
    [403, '', 'key', 'AI 接口不认这把密钥，请管理员重新填'],
    [404, reason('没有这个模型'), 'missing', 'AI 接口说：没有这个模型'],
    [404, '<h1>404</h1>', 'missing', '这个地址上没有 AI 接口，请管理员检查接口地址'],
    [413, { message: '内容太长' }, 'refused', 'AI 接口说：内容太长'],
    [409, { error: '格式不对' }, 'refused', 'AI 接口说：格式不对'],
    [402, '', 'balance', 'AI 接口的账号欠费了，请管理员去充值'],
  ])('%i %j', async (status, body, kind, message) => {
    const { ai, failure } = await ask([refuses(status, body)])
    expect(await failure()).toMatchObject({ kind, message, code: 'invalid' })
    expect(ai.asked).toHaveLength(1)
  })

  /** 各家欠费的时候真的会这么回答。 */
  it.each([
    [402, { error: { message: 'Insufficient Balance', type: 'unknown_error', code: 'invalid_request_error' } }],
    [403, { error: { code: 'AccountOverdueError', message: 'The request failed.', type: 'Forbidden' } }],
    [429, { error: { message: 'You exceeded your current quota.', type: 'x', code: 'insufficient_quota' } }],
    [429, { error: { code: '1113', message: '您的账户已欠费，请充值后重试。' } }],
    [400, { type: 'error', error: { type: 'x', message: 'Your credit balance is too low to access the API.' } }],
    [403, { code: 30001, message: 'Sorry, your account balance is insufficient' }],
    [403, { error: { code: 'insufficient_user_quota', message: '用户额度不足, 剩余额度: 0' } }],
    [400, { error: { code: 'Arrearage', message: 'Access denied.' } }],
    [200, { error: { message: '余额不足' } }],
  ])('欠费了：%i %j', async (status, body) => {
    const { ai, failure } = await ask([refuses(status, body)])
    expect(await failure()).toMatchObject({ kind: 'balance' })
    expect((await failure())!.message).toMatch(/^AI 接口的账号欠费了，请管理员去充值（接口说：.+）$/)
    expect(ai.asked).toHaveLength(1)
  })

  it('接口把密钥写在原话里时抹掉，太长的截短，换行变成空格', async () => {
    const { failure } = await ask([refuses(409, reason(`key ${KEY}\n is wrong ${'很'.repeat(500)}`))])
    const { message } = (await failure())!
    expect(message).not.toContain(KEY)
    expect(message).toMatch(/^AI 接口说：key \*\*\* is wrong 很+……$/)
    expect(message.length).toBeLessThan(230)
  })

  it('不跟着跳转走，密钥不会带到别的地址', async () => {
    const other = await startFakeAi(says('好'))
    later(other.close)
    const { failure } = await ask([(response) => response.writeHead(307, { location: `${other.url}/x` }).end()])
    expect(await failure()).toMatchObject({
      kind: 'refused',
      message: '这个地址会跳转到别处，请管理员填跳转以后的地址',
    })
    expect(other.asked).toEqual([])
  })

  it('写到上限就停了、内容不合适、写到一半说出错了，各说各的', async () => {
    const ends =
      (finish: string): Answer =>
      (response) =>
        response.writeHead(200).end(piece({ content: '一半' }) + piece({}, finish))
    const cut = await ask([ends('length')])
    expect(await cut.failure()).toMatchObject({
      kind: 'cut',
      message: '这个模型一次写不了这么长。少写几格，或者换个模型',
    })
    const blocked = await ask([ends('content_filter')])
    expect(await blocked.failure()).toMatchObject({
      kind: 'refused',
      message: 'AI 接口觉得内容不合适，没有写完。改一改小故事再试',
    })
    const broken = await ask([
      (response) =>
        response.writeHead(200).end(`${piece({ content: '一半' })}data: ${JSON.stringify(reason('算力不足'))}\n\n`),
    ])
    expect(await broken.failure()).toMatchObject({ kind: 'refused', message: 'AI 接口说：算力不足' })
    for (const { ai } of [cut, blocked, broken]) expect(ai.asked).toHaveLength(1)
  })

  it.each([
    ['网页', '<!doctype html><p>欢迎</p>'],
    ['空的', ''],
    ['别的 JSON', { ok: true }],
    ['看不懂的内容', 'data: {坏的\n\n'],
  ])('回答的是%s，说明地址不对', async (_, body) => {
    const { failure } = await ask([refuses(200, body)])
    expect(await failure()).toMatchObject({
      kind: 'format',
      message: '这个地址回答的不是 AI 接口的格式，请管理员检查接口地址',
    })
  })
})

describe('用了多少', () => {
  it('报告在说完以后、每一段里、那一段的 choices 里，都读得到；没报告就是不知道', async () => {
    const { ai, said } = await ask([uses(120, 45, '好')])
    expect(await said).toMatchObject({ answer: '好', tokens: { input: 120, output: 45 } })
    const again = async (answer: Answer) => {
      ai.next(answer)
      return (await chat([{ url: ai.url, key: KEY, model: 'm' }], [], { patience: quick, signal: never })).tokens
    }
    const ends = (...chunks: object[]): Answer =>
      refuses(200, [piece({ content: '好' }), ...chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)].join(''))
    const usage = { prompt_tokens: 7, completion_tokens: 9, total_tokens: 16 }
    expect(await again(ends({ choices: [{ delta: {}, finish_reason: 'stop', usage }] }))).toEqual({
      input: 7,
      output: 9,
    })
    // 边写边报告的，后面的才是全部。
    const early = { ...usage, completion_tokens: 1 }
    expect(await again(ends({ choices: [], usage: early }, { choices: [], usage }))).toEqual({ input: 7, output: 9 })
    expect(await again(refuses(200, { choices: [{ message: { content: '好' } }], usage }))).toEqual({
      input: 7,
      output: 9,
    })
    for (const unknown of [null, {}, { prompt_tokens: 1 }, { prompt_tokens: -1, completion_tokens: 'x' }]) {
      expect(await again(ends({ choices: [], usage: unknown }))).toBeNull()
    }
  })

  it('不认「报告用量」的接口，不带这一项再问一次，以后都不带', async () => {
    const picky: Answer = (response, asked) =>
      asked.body?.stream_options
        ? refuses(400, reason("Unknown parameter: 'stream_options'"))(response)
        : response.writeHead(200).end(piece({ content: '好' }) + reports(1, 2))
    const { ai, answer } = await ask([picky, picky, picky])
    expect(await answer).toBe('好')
    await chat([{ url: ai.url, key: KEY, model: 'm' }], [], { patience: quick, signal: never })
    expect(ai.asked.map(({ body }) => body?.stream_options !== undefined)).toEqual([true, false, false])
  })

  it('不带也不行的，说的是真正的原因', async () => {
    const { ai, failure } = await ask([refuses(422, reason('x')), refuses(400, reason('内容太长'))])
    expect(await failure()).toMatchObject({ kind: 'refused', message: 'AI 接口说：内容太长' })
    expect(ai.asked).toHaveLength(2)
  })
})

describe('有好几家', () => {
  /** 每家各答各的。 */
  async function askAll(answers: Answer[][], patience = quick) {
    const all = await Promise.all(answers.map((some) => startFakeAi(...some)))
    for (const ai of all) later(ai.close)
    const connections = all.map(({ url }, i) => ({ url, key: KEY, model: 'm', name: '甲乙丙'[i]! }))
    const asked: string[] = []
    const failed: string[] = []
    const said = chat(connections, [], {
      patience,
      signal: never,
      onAsk: ({ name }) => void asked.push(name),
      onFailure: ({ name }, { kind }) => void failed.push(`${name} ${kind}`),
    })
    const failure = said.then(
      () => null,
      (error: unknown) => error as AiError,
    )
    return { said, failure, asked, failed }
  }

  it.each([
    ['密钥不对', refuses(401), 'key'],
    ['欠费', refuses(402), 'balance'],
    ['没有这个模型', refuses(404), 'missing'],
    ['太忙', refuses(429), 'busy'],
    ['断掉', hangsUp, 'unreachable'],
    ['不是 AI 接口', refuses(200, '<html>'), 'format'],
  ])('第一家%s，马上换下一家，不等', async (_, answer, kind) => {
    const { said, asked, failed } = await askAll([[answer], [says('好')]], { ...quick, retryMs: [60_000] })
    expect(await said).toMatchObject({ answer: '好', by: { name: '乙' } })
    expect(asked).toEqual(['甲', '乙'])
    expect(failed).toEqual([`甲 ${kind}`])
  })

  it('内容不合适、不接受这次请求，换哪家都一样，不换', async () => {
    const { failure, asked } = await askAll([[refuses(400, reason('内容违规')), refuses(400, reason('内容违规'))], []])
    expect(await failure).toMatchObject({ kind: 'refused', message: 'AI 接口说：内容违规' })
    expect(asked).toEqual(['甲'])
  })

  it('写了一半断掉的不换，免得花两份钱', async () => {
    const half: Answer = (response) => {
      response.write(piece({ content: '写了一半' }))
      setTimeout(() => response.destroy(), 20)
    }
    const { failure, asked } = await askAll([[half], []])
    expect(await failure).toMatchObject({ kind: 'dropped', hasStarted: true })
    expect(asked).toEqual(['甲'])
  })

  it('都不行就过一会儿从头再来，密钥不对的不用再试；最后把每家的原因都说出来', async () => {
    const { failure, asked } = await askAll([[refuses(401)], [refuses(503), refuses(503), refuses(429)]])
    expect(await failure).toMatchObject({
      kind: 'busy',
      hasStarted: false,
      message: '2 家都没有写成。甲：AI 接口不认这把密钥，请管理员重新填；乙：AI 接口太忙了，过一会儿再试',
    })
    expect(asked).toEqual(['甲', '乙', '乙', '乙'])
  })
})

describe('等多久', () => {
  it('一直没有反应就放弃，断开连接，不再试', async () => {
    const { ai, failure } = await ask([keepsSilent])
    expect(await failure()).toMatchObject({ kind: 'silent', message: 'AI 接口一直没有反应，可以再试一次' })
    await wait(20)
    expect(ai.asked.map(({ isClosed }) => isClosed)).toEqual([true])
  })

  it('只要一直有新内容，就不算没反应', async () => {
    const { answer } = await ask([
      async (response) => {
        for (let i = 0; i < 6; i += 1) {
          response.write(piece({ content: String(i) }))
          await wait(60)
        }
        response.end()
      },
    ])
    expect(await answer).toBe('012345')
  })

  it('写起来没完，到了总时间也停', async () => {
    const endless: Answer = async (response) => {
      while (!response.destroyed) {
        response.write(piece({ content: '啊' }))
        await wait(10)
      }
    }
    const { ai, failure } = await ask([endless], quick, AbortSignal.timeout(200))
    expect(await failure()).toMatchObject({ kind: 'slow', message: 'AI 写了太久还没写完，先停下了。可以再试一次' })
    await wait(20)
    expect(ai.asked[0]!.isClosed).toBe(true)
  })

  it('叫停以后马上断开，等着再试的也不再试', async () => {
    for (const answer of [keepsSilent, refuses(503)]) {
      const stop = new AbortController()
      const { ai, failure } = await ask([answer], { ...quick, silenceMs: 60_000, retryMs: [60_000] }, stop.signal)
      const failed = failure()
      await wait(50)
      stop.abort()
      expect(await failed).toMatchObject({ kind: 'stopped' })
      await wait(20)
      expect(ai.asked.map(({ isClosed }) => isClosed)).toEqual([true])
    }
  })

  it('交回来的内容多得不正常，不再收', async () => {
    const { failure } = await ask([(response) => response.end(Buffer.alloc(65 * 1024 * 1024, ' '))], {
      ...quick,
      silenceMs: 5_000,
    })
    expect(await failure()).toMatchObject({ kind: 'format', message: 'AI 接口交回来的内容太长了，没有放进剧本' })
  })

  it('平时等多久和设计里写的一样', () => {
    expect(PATIENCE).toEqual({
      retryMs: [2_000, 8_000],
      silenceMs: 180_000,
      totalMs: 600_000,
      tryMs: 60_000,
      listMs: 10_000,
    })
  })
})

describe('填接口的时候', () => {
  const start = async (...answers: Answer[]) => {
    const ai = await startFakeAi(...answers)
    later(ai.close)
    return { ai, to: { url: ai.url, key: KEY, model: 'm' } }
  }

  it('试一句：收到第一段回答就算通，不等它写完', async () => {
    const { ai, to } = await start(async (response) => {
      response.write(': 等一下\n\n')
      response.write(piece({ content: null, reasoning_content: '想' }))
      await new Promise((done) => response.on('close', done))
    })
    expect(await tryOut(to, quick)).toBeLessThan(500)
    await wait(20)
    expect(ai.asked).toMatchObject([{ body: { model: 'm', stream: true }, isClosed: true }])
  })

  it('试一句：不通就说明原因，不重试', async () => {
    const { ai, to } = await start(refuses(503, reason('没有可用的供应商')))
    await expect(tryOut(to, quick)).rejects.toMatchObject({ message: 'AI 接口说：没有可用的供应商' })
    expect(ai.asked).toHaveLength(1)
    const waits: Answer = async (response) => {
      while (!response.destroyed) {
        response.write(': 等一下\n\n')
        await wait(10)
      }
    }
    ai.next(waits)
    await expect(tryOut(to, { ...quick, tryMs: 60 })).rejects.toMatchObject({ kind: 'silent' })
    ai.next(refuses(200, { ok: true }))
    await expect(tryOut(to, quick)).rejects.toMatchObject({ kind: 'format' })
  })

  it('列出模型，重复的只留一个', async () => {
    const { ai, to } = await start(refuses(200, { data: [{ id: 'b' }, { id: 'a' }, { id: 'b' }, { name: 'c' }] }))
    expect(await listModels(to, quick)).toEqual(['b', 'a'])
    expect(ai.asked).toMatchObject([{ path: '/v1/models', authorization: `Bearer ${KEY}`, body: null }])
    ai.next(refuses(200, '<html>'))
    await expect(listModels(to, quick)).rejects.toMatchObject({ kind: 'format' })
    ai.next(refuses(401))
    await expect(listModels(to, quick)).rejects.toMatchObject({ kind: 'key' })
    ai.next(keepsSilent)
    await expect(listModels(to, { ...quick, listMs: 50 })).rejects.toMatchObject({ kind: 'silent' })
  })
})
