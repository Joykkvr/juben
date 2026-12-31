import { createServer } from 'node:http'
import type { ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

const BASE = 'AbCd1234efGH'
/** 填到「飞书选题」页的三样。 */
export const FEISHU = {
  appId: 'cli_a1b2c3d4',
  secret: 'feishu-secret-0123456789',
  table: `https://qinghe.feishu.cn/base/${BASE}`,
}

/** 按北京时间，几天以前是哪一天，写成选题编号里的样子。 */
export const dayAgo = (days: number, now = Date.now()): string =>
  new Date(now + (8 - 24 * days) * 3_600_000).toISOString().slice(0, 10).replaceAll('-', '/')

export interface FakeRow {
  record_id: string
  fields?: Record<string, unknown>
}

const text = (words: string) => [{ text: words, type: 'text' }]
/** 公式算出来的，多包着一层。 */
export const formula = (value: string | number) =>
  typeof value === 'number' ? { type: 2, value: [value] } : { type: 1, value: text(value) }

/** 表格里的一行，格式和机器人写的一样。 */
export function row(
  record_id: string,
  number: string,
  title: string,
  { story = `${title}的脚本。`, score = '' }: { story?: string; score?: number | '' } = {},
): FakeRow {
  const body = [
    title,
    '来源：抖音',
    `介绍：（视频文案）${title}`,
    `原文：https://www.example.com/share/video/${record_id}/?from=1`,
    ...(score === '' ? [] : [`总分 ${score}/10`]),
    '出场：小兔子、小萝卜',
    `脚本：${story}`,
  ]
  return {
    record_id,
    fields: {
      选题编号: text(number),
      标题: formula(title),
      总分: formula(score),
      本条: formula(`${body.join('\n')}\n\n`),
      全文: text(`【每日脚本】${title}`),
    },
  }
}

export interface FeishuAsked {
  method: string
  /** 前面带着是哪一个地址：/accounts 或 /open。 */
  path: string
  query: Record<string, string>
  authorization: string | undefined
  body: Record<string, unknown> | null
}

type Answer = (response: ServerResponse) => unknown
const json = (status: number, body: unknown): Answer => {
  const content = JSON.stringify(body)
  return (response) => response.writeHead(status, { 'content-type': 'application/json' }).end(content)
}
const refuse = (code: number, error_description: string) => json(400, { error: 'invalid', error_description, code })

/** 假的飞书，在本机的一个空闲端口上。只会读表格那几个接口，别的都说没有。不靠 Vitest 收尾，用完要自己 close。 */
export async function startFakeFeishu() {
  const asked: FeishuAsked[] = []
  /** 下一次问到网址里带着这一段的，改成这么答。 */
  const surprises: { part: string; answer: (one: FeishuAsked) => Answer }[] = []
  /** 飞书那边现在的样子，直接改就行。 */
  const state = {
    appId: FEISHU.appId,
    secret: FEISHU.secret,
    /** 有的是哪一张表格，也就是链接的最后一段。 */
    base: BASE,
    scopes: ['bitable:app:readonly'],
    tables: ['使用说明', '每日选题', '每日脚本'],
    columns: ['选题编号', '序号', '全文', '本条', '标题', '总分', '日期'],
    rows: [] as FakeRow[],
    /** 一页最多给这么多，不管要多少。 */
    pageSize: 500,
    tokenSeconds: 7200,
  }
  let tokens = 0

  const page = (items: unknown[], { page_size = '20', page_token = '0' }: FeishuAsked['query']) => {
    const start = Number(page_token)
    const end = start + Math.min(Number(page_size), state.pageSize)
    const has_more = end < items.length
    const data = {
      items: items.slice(start, end),
      has_more,
      total: items.length,
      ...(has_more && { page_token: `${end}` }),
    }
    return json(200, { code: 0, msg: 'success', data })
  }

  const answer = ({ method, path, query, authorization, body }: FeishuAsked): Answer => {
    if (path === '/accounts/oauth/v3/token') {
      if (body?.client_id !== state.appId) return refuse(20048, 'The specified app does not exist.')
      if (body.client_secret !== state.secret) return refuse(20002, 'The client secret is invalid.')
      if (!state.scopes.includes(String(body.scope))) return refuse(20068, 'The provided scope list contains scopes…')
      tokens += 1
      return json(200, {
        code: 0,
        access_token: `token-${tokens}`,
        expires_in: state.tokenSeconds,
        token_type: 'Bearer',
      })
    }
    if (tokens === 0 || authorization !== `Bearer token-${tokens}`) {
      return json(400, { code: 99991663, msg: 'Invalid access token for authorization.', error: { log_id: '2026' } })
    }
    const [, base, rest] = /^\/open\/open-apis\/bitable\/v1\/apps\/(\w+)\/tables(\/.+)?$/.exec(path) ?? []
    if (!base) return json(404, { code: 99991400, msg: '假的飞书没有这个接口' })
    if (base !== state.base) return json(200, { code: 91402, msg: 'NOTEXIST' })
    const wanted = `/tbl${state.tables.indexOf('每日脚本')}`
    if (method === 'GET' && !rest)
      return page(
        state.tables.map((name, i) => ({ table_id: `tbl${i}`, name })),
        query,
      )
    if (method === 'GET' && rest === `${wanted}/fields`) {
      return page(
        state.columns.map((field_name) => ({ field_name, type: 1 })),
        query,
      )
    }
    if (method === 'POST' && rest === `${wanted}/records/search`) return search(body!, query)
    return json(200, { code: 1254041, msg: 'TableIdNotFound' })
  }

  const search = (body: Record<string, unknown>, query: FeishuAsked['query']): Answer => {
    const names = body.field_names as string[]
    const [sort] = body.sort as [{ field_name: string; desc: boolean }]
    if (names.some((name) => !state.columns.includes(name)))
      return json(200, { code: 1254045, msg: 'FieldNameNotFound' })
    const key = ({ fields }: FakeRow) => JSON.stringify(fields?.[sort.field_name] ?? '')
    const order = sort.desc ? -1 : 1
    const rows = state.rows.toSorted((a, b) => (key(a) === key(b) ? 0 : key(a) < key(b) ? -order : order))
    const only = ({ record_id, fields }: FakeRow) => ({
      record_id,
      fields: fields && Object.fromEntries(names.filter((name) => name in fields).map((name) => [name, fields[name]])),
    })
    return page(rows.map(only), query)
  }

  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const { pathname, searchParams } = new URL(request.url!, 'http://localhost')
      const content = Buffer.concat(chunks).toString()
      const one: FeishuAsked = {
        method: request.method!,
        path: pathname,
        query: Object.fromEntries(searchParams),
        authorization: request.headers.authorization,
        body: content ? (JSON.parse(content) as FeishuAsked['body']) : null,
      }
      asked.push(one)
      const surprise = surprises.findIndex(({ part }) => pathname.includes(part))
      void (surprise === -1 ? answer(one) : surprises.splice(surprise, 1)[0]!.answer(one))(response)
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    asked,
    state,
    once: (part: string, reply: Answer) => void surprises.push({ part, answer: () => reply }),
    /** 下一次问到网址里带着这一段的，先扣着。问到时是什么样就答什么，只是晚一点才送到。 */
    hold(part: string) {
      let [arrive, release] = [() => {}, () => {}]
      const arrived = new Promise<void>((done) => (arrive = done))
      const isReleased = new Promise<void>((done) => (release = done))
      surprises.push({
        part,
        answer(one) {
          const usual = answer(one)
          arrive()
          return async (response) => {
            await isReleased
            await usual(response)
          }
        },
      })
      return { arrived, release: () => release() }
    },
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}

/** 飞书的地址在主机里是写死的。测试时把发往那里的请求都转给假的，不会连到真的飞书。返回怎么恢复原样。 */
export function divertFeishu(url: string): () => void {
  const { fetch } = globalThis
  globalThis.fetch = (to, init) =>
    fetch(typeof to === 'string' ? to.replace(/^https:\/\/(accounts|open)\.feishu\.cn(?=\/)/, `${url}/$1`) : to, init)
  return () => void (globalThis.fetch = fetch)
}
