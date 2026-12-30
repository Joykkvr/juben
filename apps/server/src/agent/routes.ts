import type { HttpBindings } from '@hono/node-server'
import { AGENT_APPS, agentAppSchema, api } from '@juben/contract'
import type { AgentApp, AgentState } from '@juben/contract'
import {
  createMcpHandler,
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
  localhostAllowedOrigins,
  originValidationResponse,
} from '@modelcontextprotocol/server'
import type { Context } from 'hono'
import { ApiError } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'
import type { AgentAccess } from './connection.ts'
import { agentTools } from './tools.ts'

/** 是不是主机这台电脑自己发来的：两头是同一个地址。别的电脑连过来，那一头是它自己的地址。 */
function isHere(c: Context): boolean {
  const { remoteAddress, localAddress } = (c.env as HttpBindings).incoming.socket
  return remoteAddress !== undefined && remoteAddress === localAddress
}

const refuse = (status: number, message: string): Response =>
  Response.json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }, { status })

/** 打开 Agent 连接的几个接口，和 Agent 自己来读写剧本的地址。主机关闭前要先 close。 */
export function agentRoutes(app: App, services: Services): { close: () => Promise<void> } {
  const { agent, agentApps, port } = services

  const state = async (c: Context): Promise<AgentState> => {
    const [current, projects] = await Promise.all([agent.current(), agent.projects()])
    // 配置里有钥匙，只给坐在主机前面的管理员看。
    const isShown = current && isHere(c)
    const about = async (id: AgentApp) => ({
      id,
      seenAt: agent.seenAt(id)?.toISOString() ?? null,
      ...(await agentApps.about(id, { port: port(), key: current!.key })),
    })
    return {
      isHere: isHere(c),
      isOn: current !== null,
      by: current?.user.name ?? null,
      projects,
      apps: isShown ? await Promise.all((Object.keys(AGENT_APPS) as AgentApp[]).map(about)) : [],
    }
  }
  const requireHere = (c: Context) => {
    if (!isHere(c)) throw new ApiError('forbidden', '要在主机那台电脑上改')
  }

  mount(app, api.agent, ({ c }) => state(c))

  mount(app, api.updateAgent, async ({ body, session, c }) => {
    requireHere(c)
    if (body.projects !== undefined) await agent.limitTo(body.projects)
    if (body.isOn !== undefined) await (body.isOn ? agent.turnOn(session.user) : agent.turnOff())
    return state(c)
  })

  mount(app, api.connectAgentApp, async ({ params, c }) => {
    requireHere(c)
    const current = await agent.current()
    if (!current) throw new ApiError('conflict', 'Agent 连接已经关了，要先打开')
    await agentApps.connect(params.app, { port: port(), key: current.key })
    return state(c)
  })

  const { serverFor, done } = agentTools(services)
  let isClosing = false
  const handler = createMcpHandler(({ authInfo }) => serverFor(authInfo!.extra!.access as AgentAccess))
  // 不在 /api 下面，登录和来源都由这里自己核对。
  app.all('/mcp/:app', async (c) => {
    const request = c.req.raw
    const strange =
      hostHeaderValidationResponse(request, localhostAllowedHostnames()) ??
      originValidationResponse(request, localhostAllowedOrigins())
    if (strange) return strange
    const { data: name } = agentAppSchema.safeParse(c.req.param('app'))
    if (!name) return refuse(404, '没有这个地址，请到 Plume 的「设置 → 扩展 → Agent 连接」里重新复制')
    const key = /^Bearer (.+)$/i.exec(c.req.header('authorization') ?? '')?.[1] ?? ''
    const access = isHere(c) ? await agent.admit(name, key) : null
    if (isClosing) return refuse(503, 'Plume 正在退出，等它重新打开再试')
    // 用 403：回 401 的话，有的应用会去走网页登录，反而看不到原因。
    if (!access) {
      return refuse(403, '连不上 Plume：到主机那台电脑的「设置 → 扩展 → Agent 连接」看看开关开着没有，再重新复制配置')
    }
    return handler.fetch(request, { authInfo: { token: key, clientId: name, scopes: [], extra: { access } } })
  })

  return {
    async close() {
      isClosing = true
      await done()
    },
  }
}
