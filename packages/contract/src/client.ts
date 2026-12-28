import type { z } from 'zod'
import { errorSchema } from './common.ts'
import type { ErrorCode } from './common.ts'
import type { Route } from './routes.ts'

/** 主机回复的错误，或者根本连不上主机（offline）。message 可以直接给用户看。 */
export class RequestError extends Error {
  readonly code: ErrorCode | 'offline'

  constructor(code: ErrorCode | 'offline', message: string) {
    super(message)
    this.code = code
  }
}

export type Send = (path: string, init: RequestInit) => Promise<Response>

/** 发请求，把各种失败统一成 RequestError。上传图片等不走约定的接口也用它。 */
export async function sendChecked(send: Send, path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response
  try {
    response = await send(path, init)
  } catch {
    throw new RequestError('offline', '连不上主机，请检查网络后再试')
  }
  if (response.ok) return response
  const failure = errorSchema.safeParse(await response.json().catch(() => null))
  if (failure.success) throw new RequestError(failure.data.error.code, failure.data.error.message)
  throw new RequestError('internal', `主机出错了（${response.status}）`)
}

type Empty = Record<never, never>
/** 没有必填内容时，这一项可以不传。 */
type Field<K extends string, V> = Empty extends V ? { [key in K]?: V } : { [key in K]: V }
type Input<P extends z.ZodType, B extends z.ZodType> = Field<'params', z.input<P>> & Field<'body', z.input<B>>
type Args<I> = Empty extends I ? [input?: I] : [input: I]

/** 按约定调用接口，返回值也按约定核对。 */
export const createClient =
  (send: Send) =>
  async <P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
    route: Route<P, B, R>,
    ...[input]: Args<Input<P, B>>
  ): Promise<z.output<R>> => {
    const params = (input?.params ?? {}) as Record<string, string>
    const path = route.path.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(params[name]!))
    const init: RequestInit = { method: route.method }
    if (route.method !== 'GET') {
      init.headers = { 'Content-Type': 'application/json' }
      init.body = JSON.stringify(input?.body ?? {})
    }
    const response = await sendChecked(send, path, init)
    return route.response.parse(await response.json())
  }
