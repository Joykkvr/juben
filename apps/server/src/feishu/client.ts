import { z } from 'zod'
import { ApiError } from '../errors.ts'
import { parseJson, quoted } from '../outside.ts'

/** 飞书的地址写死，不从填的表格链接里推，免得把应用密钥发到别处。 */
const TOKEN_URL = 'https://accounts.feishu.cn/oauth/v3/token'
const BASES_URL = 'https://open.feishu.cn/open-apis/bitable/v1/apps'
/** 换来的凭证只有这一项权限。应用自己还有别的权限时，Plume 也只能看表格。 */
const SCOPE = 'bitable:app:readonly'
/** 提前这么久换新的凭证，免得读到一半过期。 */
const EARLY_MS = 5 * 60_000

export interface FeishuApp {
  appId: string
  secret: string
}

const REFILL = '请管理员到「设置」的「AI 写作」里重新填'
const CONSOLE = '请管理员在飞书开放平台的'
const WRONG_SECRET = `App Secret 不对，${REFILL}。在飞书里重置过的话，要填新的`
const NOT_PUBLISHED = `这个飞书应用还不能用，${CONSOLE}「版本管理与发布」里发布它`
const NO_SCOPE = `这个飞书应用没有权限，${CONSOLE}「权限管理」里开通「查看、评论和导出多维表格」`
const TURNED_OFF = '这个飞书应用停用了，请管理员在飞书管理后台的「应用管理」里启用它'
const NOT_FOUND = '找不到这张表格，可能删掉了，或者链接填错了'
const BUSY = '飞书太忙了，过一会儿再试'

/** 飞书说不行的时候，该由谁去哪里改。编号照官方文档。没列出来的，把飞书的原话给用户看。 */
const ADVICE: Record<number, string> = {
  20048: `飞书里没有这个 App ID，${REFILL}`,
  20002: WRONG_SECRET,
  20130: WRONG_SECRET,
  20009: NOT_PUBLISHED,
  20069: NOT_PUBLISHED,
  20068: NO_SCOPE,
  99991672: NO_SCOPE,
  99991662: TURNED_OFF,
  99991673: TURNED_OFF,
  // 换来的凭证提前作废了。没读成就会丢掉它，再试一次用的是新的。
  99991663: '飞书的登录过期了，再试一次就好',
  91403: '这张表格没有让这个飞书应用看。打开表格，在右上角「…」的「更多」里点「添加文档应用」，把它加进去',
  1254302: '这张表格开了高级权限，要在「添加文档应用」那里给这个飞书应用「可管理」',
  91402: NOT_FOUND,
  1254003: NOT_FOUND,
  1254040: NOT_FOUND,
  99991401: `这个飞书应用开了 IP 白名单，主机不在里面，${CONSOLE}「安全设置」里加上`,
  99991403: '公司这个月调用飞书接口的次数用完了，下个月才能接着用',
  99991400: BUSY,
  1254290: BUSY,
  1254291: BUSY,
  // 刚复制出来的表格，还没有复制完。
  1254036: BUSY,
  // 刚改过很多内容，还在算。
  1254607: BUSY,
  1255040: BUSY,
  20050: BUSY,
}

const problem = (message: string) => new ApiError('invalid', message)

/** 换凭证的接口把原话放在 error_description 里，其他的放在 msg 里。 */
const answerSchema = z.object({ code: z.number(), msg: z.string().nullish(), error_description: z.string().nullish() })

/** 发一次请求，核对回答的格式。不管怎么没成，抛出来的都是能直接给用户看的，里面没有 secrets。 */
async function send<T>(
  url: string,
  init: RequestInit & { signal: AbortSignal },
  schema: z.ZodType<T>,
  ...secrets: string[]
): Promise<T> {
  const { status, text } = await fetch(url, { ...init, redirect: 'manual' })
    .then(async (response) => ({ status: response.status, text: await response.text() }))
    .catch(() => {
      const isSilent = init.signal.aborted
      throw problem(isSilent ? '飞书一直没有反应，可以再试一次' : '连不上飞书，看看主机那台电脑能不能上网')
    })
  const body = parseJson(text)
  const { data: answer } = answerSchema.safeParse(body)
  if (answer && answer.code !== 0) {
    const said = quoted(answer.error_description || answer.msg || '', ...secrets)
    throw problem(ADVICE[answer.code] ?? `${said ? `飞书说：${said}` : '飞书不接受这次请求'}（${answer.code}）`)
  }
  const { data } = schema.safeParse(body)
  if (answer && data) return data
  if (status === 429 || status >= 500) throw problem(BUSY)
  // 公司的网络要先登录时，会答一个网页，或者跳转走。
  throw problem('收到的不是飞书的回答，看看主机那台电脑能不能上网')
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number() })

/** 以应用的身份看飞书的多维表格。只有看的接口，凭证只放在内存里。 */
export class FeishuClient {
  private readonly timeoutMs: number
  private token: { of: string; value: string; until: number } | null = null

  constructor(timeoutMs: number) {
    this.timeoutMs = timeoutMs
  }

  /** 看这个表格。返回的函数用来问它下面的接口，全部问完最多等 timeoutMs。 */
  open(app: FeishuApp, base: string) {
    const signal = AbortSignal.timeout(this.timeoutMs)
    return async <T>(path: string, schema: z.ZodType<T>, body?: object): Promise<T> => {
      try {
        const token = await this.tokenOf(app, signal)
        const init = {
          method: body ? 'POST' : 'GET',
          headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
          ...(body && { body: JSON.stringify(body) }),
          signal,
        }
        return (await send(`${BASES_URL}/${base}${path}`, init, z.object({ data: schema }), token, app.secret)).data
      } catch (error) {
        // 权限写在凭证里。刚开通的权限、刚换的密钥，都要换一张新的才算数。
        this.token = null
        throw error
      }
    }
  }

  private async tokenOf({ appId, secret }: FeishuApp, signal: AbortSignal): Promise<string> {
    const of = `${appId} ${secret}`
    if (this.token?.of === of && Date.now() < this.token.until) return this.token.value
    const body = { grant_type: 'client_credentials', client_id: appId, client_secret: secret, scope: SCOPE }
    const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal }
    const { access_token: value, expires_in } = await send(TOKEN_URL, init, tokenSchema, secret)
    this.token = { of, value, until: Date.now() + expires_in * 1000 - EARLY_MS }
    return value
  }
}
