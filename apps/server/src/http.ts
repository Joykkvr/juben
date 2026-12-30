import { ERROR_STATUS, MAX_IMAGE_BYTES } from '@juben/contract'
import type { ErrorCode, Role, Route } from '@juben/contract'
import { UPGRADE_PACKAGE_PATH } from '@juben/shell'
import type { Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { except } from 'hono/combine'
import type { z } from 'zod'
import type { Session } from './auth/session.ts'
import { isSameOrigin, sessionFrom } from './auth/session.ts'
import { ApiError } from './errors.ts'
import type { Services } from './services.ts'

export type Env = { Variables: { session: Session | null } }
export type App = Hono<Env>

const LEVEL: Record<Role, number> = { viewer: 0, editor: 1, admin: 2 }

export function requireRole(session: Session | null, role: Role): Session {
  if (!session) throw new ApiError('unauthorized', '还没有加入，或者这台电脑已经被退出')
  if (LEVEL[session.user.role] < LEVEL[role]) throw new ApiError('forbidden', '你的身份不能做这个操作')
  return session
}

function check<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  throw new ApiError('invalid', result.error.issues[0]?.message ?? '内容格式不对')
}

async function readBody(c: Context): Promise<unknown> {
  if (c.req.method === 'GET') return {}
  const text = await c.req.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new ApiError('invalid', '内容格式不对')
  }
}

interface Input<P extends z.ZodType, B extends z.ZodType> {
  params: z.output<P>
  body: z.output<B>
  c: Context<Env>
}

/** 按约定注册一个要登录的接口：先核对身份，再校验参数，返回前核对结果。 */
export function mount<P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
  app: App,
  route: Route<P, B, R>,
  handler: (input: Input<P, B> & { session: Session }) => Promise<z.input<R>>,
): void {
  const { access } = route
  if (access === 'public') throw new Error(`${route.path} 不用登录，请用 mountPublic`)
  app.on(route.method, route.path, async (c) => {
    const session = requireRole(c.get('session'), access)
    const params = check(route.params, c.req.param())
    const body = check(route.body, await readBody(c))
    return c.json(route.response.parse(await handler({ params, body, session, c })) as object)
  })
}

export function mountPublic<P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
  app: App,
  route: Route<P, B, R>,
  handler: (input: Input<P, B>) => Promise<z.input<R>>,
): void {
  if (route.access !== 'public') throw new Error(`${route.path} 要登录，请用 mount`)
  app.on(route.method, route.path, async (c) => {
    const params = check(route.params, c.req.param())
    const body = check(route.body, await readBody(c))
    return c.json(route.response.parse(await handler({ params, body, c })) as object)
  })
}

/** 一次请求最多收这么多：一张最大的参考图，加上缩略图和表单。 */
const MAX_BODY_BYTES = MAX_IMAGE_BYTES + 1024 * 1024

/** 所有 /api 请求先过这里：限制大小、核对来源、认出是谁。 */
export function guard(app: App, { db, visitors }: Pick<Services, 'db' | 'visitors'>): void {
  const tooLarge = () => {
    throw new ApiError('too_large', '内容太大了，图片不能超过 20 MB')
  }
  // 更新包不进内存，先核对身份再边收边写硬盘，大小由它自己限制。
  app.use('/api/*', except(UPGRADE_PACKAGE_PATH, bodyLimit({ maxSize: MAX_BODY_BYTES, onError: tooLarge })))
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && !isSameOrigin(c.req.header('origin'), c.req.header('host'))) {
      throw new ApiError('forbidden', '请求不是从 Plume 的页面发出的')
    }
    const session = await sessionFrom(db, c.req.header('cookie'))
    if (session) visitors.note(session.deviceId)
    c.set('session', session)
    await next()
    c.header('Cache-Control', c.res.headers.get('Cache-Control') ?? 'no-store')
  })
}

const reply = (c: Context, code: ErrorCode, message: string) => c.json({ error: { code, message } }, ERROR_STATUS[code])

export function handleErrors(app: App): void {
  app.onError((error, c) => {
    if (error instanceof ApiError) return reply(c, error.code, error.message)
    console.error(`[${c.req.method} ${c.req.path}]`, error)
    return reply(c, 'internal', '主机出错了，请稍后再试')
  })
}
