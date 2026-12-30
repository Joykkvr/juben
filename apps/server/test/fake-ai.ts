import { createServer } from 'node:http'
import type { ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import type { ProviderInput, ProviderModel } from '@juben/contract'

export const modelOf = (id: string, more: Partial<ProviderModel> = {}): ProviderModel => ({
  id,
  name: '',
  input: null,
  output: null,
  ...more,
})
/** 加一家供应商时要填的。 */
export const providerOf = (url: string, more: Partial<ProviderInput> = {}): ProviderInput => ({
  name: '写作接口',
  url,
  key: 'sk-test',
  models: [modelOf('写手')],
  ...more,
})

export interface Asked {
  path: string
  authorization: string | undefined
  /** 发来的内容。列出模型时没有。 */
  body: {
    model: string
    stream: boolean
    messages: { role: string; content: string }[]
    stream_options?: { include_usage: boolean }
  } | null
  /** 对方已经断开了。 */
  isClosed: boolean
}
export type Answer = (response: ServerResponse, asked: Asked) => unknown
/** 不管问什么都这么答。 */
type Reply = (response: ServerResponse) => unknown

/** 边写边交的一段：data 后面跟着 JSON。 */
export const piece = (delta: object, finish: string | null = null): string =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`

/** 说完以后报告用了多少，和真的接口一样，请求里要了才报告。 */
export const reports = (input: number, output: number): string =>
  `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: input, completion_tokens: output } })}\n\n`

/** 像真的接口那样，一段一段交回来，用了 input 和 output 这么多 tokens。 */
export const uses =
  (input: number, output: number, ...texts: string[]): Answer =>
  async (response, { body }) => {
    response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
    response.write(piece({ role: 'assistant', content: '' }))
    for (const text of texts) {
      response.write(piece({ content: text }))
      await wait(1)
    }
    response.write(piece({}, 'stop'))
    if (body?.stream_options?.include_usage) response.write(reports(input, output))
    response.end('data: [DONE]\n\n')
  }
export const says = (...texts: string[]): Answer => uses(1_000, 2_000, ...texts)

export const refuses =
  (status: number, body: unknown = ''): Reply =>
  (response) =>
    response
      .writeHead(status, { 'content-type': typeof body === 'string' ? 'text/html' : 'application/json' })
      .end(typeof body === 'string' ? body : JSON.stringify(body))

/** 收下请求，什么都不回答。 */
export const keepsSilent: Reply = () => {}
export const hangsUp: Reply = (response) => response.destroy()

/**
 * 假的 AI 接口，在本机的一个空闲端口上。每次怎么答由测试说了算，不连外面，不花钱。
 * 页面测试也用它，所以不靠 Vitest 收尾，用完要自己 close。
 */
export async function startFakeAi(...answers: Answer[]) {
  const asked: Asked[] = []
  const queue = answers
  let usual: Answer = refuses(500, { error: { message: '测试没有说怎么答' } })

  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString()
      const one: Asked = {
        path: request.url!,
        authorization: request.headers.authorization,
        body: text ? (JSON.parse(text) as Asked['body']) : null,
        isClosed: false,
      }
      response.on('close', () => (one.isClosed = true))
      asked.push(one)
      const answer = queue.shift() ?? usual
      void answer(response, one)
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    /** 收到过的请求，按先后。 */
    asked,
    /** 接下来几次依次这么答。 */
    next: (...more: Answer[]) => void queue.push(...more),
    /** 没有另外说的时候都这么答。 */
    always: (answer: Answer) => void (usual = answer),
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}
