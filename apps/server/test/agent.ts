import { request } from 'node:http'
import { networkInterfaces } from 'node:os'
import { api } from '@juben/contract'
import type { AgentApp, AgentState, AgentTool } from '@juben/contract'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { ClientOptions } from '@modelcontextprotocol/client'
import type { Computer } from './harness.ts'
import { later } from './temporary.ts'

/** 从要复制的命令里取出钥匙。 */
export const keyIn = (state: AgentState): string => /Bearer ([\w-]+)/.exec(state.apps[0]!.snippet)![1]!

/** 打开 Agent 连接，返回钥匙。 */
export const turnOn = async (computer: Computer): Promise<string> =>
  keyIn(await computer.call(api.updateAgent, { body: { isOn: true } }))

/** 用官方的客户端连上，和真的 Agent 一样。没做成的，抛出它看到的说明。 */
export async function connect(port: number, key: string, app: AgentApp = 'claude-code', options?: ClientOptions) {
  const client = new Client({ name: '测试', version: '1.0.0' }, options)
  const headers = { Authorization: `Bearer ${key}` }
  const url = new URL(`http://127.0.0.1:${port}/mcp/${app}`)
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }))
  later(() => client.close())
  const use = async <T>(name: AgentTool, args: Record<string, unknown> = {}): Promise<T> => {
    const { content, isError } = await client.callTool({ name, arguments: args })
    const { text } = content[0] as { text: string }
    if (isError) throw new Error(text)
    return JSON.parse(text) as T
  }
  return { client, use }
}

interface Knock {
  key: string
  app?: string
  headers?: Record<string, string>
  /** 从这台电脑的哪个地址连过去。 */
  from?: string | undefined
}

/** 自己发一个旧协议的请求，来源和 Host 随便写。返回状态码和内容。 */
export const knock = (port: number, { key, app = 'codex', headers = {}, from }: Knock) =>
  new Promise<{ status: number; text: string }>((done, fail) => {
    const asking = request({
      host: '127.0.0.1',
      port,
      ...(from && { localAddress: from }),
      method: 'POST',
      path: `/mcp/${app}`,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${key}`,
        ...headers,
      },
    })
    asking.on('error', fail)
    asking.on('response', (reply) => {
      let text = ''
      reply.setEncoding('utf8').on('data', (chunk: string) => (text += chunk))
      reply.on('end', () => done({ status: reply.statusCode!, text }))
    })
    const params = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: '测试', version: '1' } }
    asking.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params }))
  })

/** 这台电脑在局域网里的地址。从它连到 127.0.0.1，主机看到的就和别的电脑一样。没有连网络时没有。 */
export const lanAddress = (): string | undefined =>
  Object.values(networkInterfaces())
    .flat()
    .find((one) => one?.family === 'IPv4' && !one.internal)?.address
