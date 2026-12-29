import { LOGIN_COOKIE } from '@juben/shell'
import { parse } from 'hono/utils/cookie'
import type { Db } from '../db/open.ts'
import type { User } from '../db/generated/client.ts'
import { digest } from './secrets.ts'

/** 浏览器允许的最长时间。每次打开应用都会重新计时。 */
export const COOKIE_MAX_AGE = 400 * 24 * 3600

export interface Session {
  user: User
  deviceId: string
}

const SEEN_INTERVAL_MS = 3600_000

/** 从请求头里认出是谁。网页请求和协作连接都走这里。 */
export async function sessionFrom(db: Db, cookieHeader: string | undefined | null): Promise<Session | null> {
  const key = cookieHeader ? parse(cookieHeader, LOGIN_COOKIE)[LOGIN_COOKIE] : undefined
  if (!key) return null
  const device = await db.device.findUnique({ where: { keyHash: digest(key) }, include: { user: true } })
  if (!device || device.revokedAt || device.user.disabledAt) return null
  if (Date.now() - device.lastSeenAt.getTime() > SEEN_INTERVAL_MS) {
    await db.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } })
  }
  return { user: device.user, deviceId: device.id }
}

/** 别的网站也能让浏览器往主机发请求，所以要核对请求确实来自主机自己的页面。 */
export const isSameOrigin = (origin: string | null | undefined, host: string | null | undefined): boolean =>
  Boolean(host) && origin === `http://${host}`
