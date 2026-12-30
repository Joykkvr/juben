import { api } from '@juben/contract'
import type { Me } from '@juben/contract'
import { newId } from '@juben/script'
import { LOGIN_COOKIE } from '@juben/shell'
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError } from '../errors.ts'
import { mount, mountPublic } from '../http.ts'
import type { App } from '../http.ts'
import { nextColor } from '../members/colors.ts'
import { readSetting, SETTINGS, writeSetting } from '../services.ts'
import type { Services } from '../services.ts'
import { digest, newSecret, sameSecret } from './secrets.ts'
import { COOKIE_MAX_AGE, sessionFrom } from './session.ts'

function remember(c: Context, key: string): void {
  setCookie(c, LOGIN_COOKIE, key, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: COOKIE_MAX_AGE })
}

/** 给这台电脑发一把登录密钥，写进页面脚本读不到的 cookie。 */
async function addDevice(db: Db, c: Context, userId: string, name: string): Promise<void> {
  const key = newSecret()
  const now = new Date()
  await db.device.create({
    data: { id: newId(), keyHash: digest(key), userId, name, createdAt: now, lastSeenAt: now },
  })
  remember(c, key)
}

export function authRoutes(app: App, services: Services): void {
  const { db } = services
  const meOf = async (user: User): Promise<Me> => ({
    user: { id: user.id, name: user.name, role: user.role, color: user.color },
    teamName: (await readSetting(db, SETTINGS.teamName)) ?? '',
    version: services.version,
  })

  // 主机那台电脑用本机钥匙进入：第一次用来设置团队，以后以第一位管理员的身份登录。
  mountPublic(app, api.owner, async ({ body, c }) => {
    if (!sameSecret(body.key, services.ownerKey)) {
      throw new ApiError('forbidden', '本机进入链接已经失效，请用主机最新显示的链接')
    }
    const ownerId = await readSetting(db, SETTINGS.ownerId)
    if (ownerId) {
      const current = await sessionFrom(db, c.req.header('cookie'))
      const owner = await db.user.findUniqueOrThrow({ where: { id: ownerId } })
      if (current?.user.id !== ownerId) await addDevice(db, c, ownerId, body.deviceName)
      return meOf(owner)
    }
    if (!body.setup) throw new ApiError('invalid', '请先填写团队名和你的名字')
    const { teamName, name } = body.setup
    const owner = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { id: newId(), name, role: 'admin', color: nextColor(0), createdAt: new Date() },
      })
      await writeSetting(tx, SETTINGS.teamName, teamName)
      await writeSetting(tx, SETTINGS.ownerId, user.id)
      return user
    })
    await addDevice(db, c, owner.id, body.deviceName)
    return meOf(owner)
  })

  mountPublic(app, api.join, async ({ body, c }) => {
    const invite = await db.invite.findUnique({
      where: { codeHash: digest(body.code) },
      include: { user: true },
    })
    // 不透露邀请码属于谁。
    if (!invite || invite.user.disabledAt) throw new ApiError('not_found', '邀请码不对，请检查有没有复制完整')
    const now = new Date()
    if (invite.expiresAt <= now) throw new ApiError('invite_expired', '这个邀请码过期了，请管理员再发一个')
    // 两个人同时用同一个邀请码时，只有一个能改到这一行。
    const claimed = await db.invite.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: now } })
    if (claimed.count === 0) throw new ApiError('invite_expired', '这个邀请码已经用过了，请管理员再发一个')
    await addDevice(db, c, invite.userId, body.deviceName)
    return meOf(invite.user)
  })

  mount(app, api.me, async ({ session, c }) => {
    // 每次打开都重新计时，常用的电脑不会过期。
    remember(c, getCookie(c, LOGIN_COOKIE)!)
    return meOf(session.user)
  })

  mount(app, api.updateMe, async ({ body, session }) => {
    return meOf(await db.user.update({ where: { id: session.user.id }, data: body }))
  })
}
