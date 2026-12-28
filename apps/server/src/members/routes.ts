import { api } from '@juben/contract'
import type { Invite } from '@juben/contract'
import { newId } from '@juben/script'
import { digest, newSecret } from '../auth/secrets.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import { readSetting, SETTINGS } from '../services.ts'
import type { Services } from '../services.ts'
import { lanAddresses } from './addresses.ts'
import { nextColor } from './colors.ts'

const INVITE_DAYS = 7
const ok = { ok: true } as const

export function memberRoutes(app: App, { db, collab, port }: Services): void {
  async function invite(userId: string): Promise<Invite> {
    const code = newSecret()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + INVITE_DAYS * 24 * 3600_000)
    await db.$transaction([
      // 再发一个时，之前没用的作废，免得流出去的旧邀请码还能用。
      db.invite.deleteMany({ where: { userId, usedAt: null } }),
      db.invite.create({ data: { id: newId(), codeHash: digest(code), userId, createdAt: now, expiresAt } }),
    ])
    const hosts = lanAddresses()
    // 邀请码放在 # 后面，浏览器不会把它发到服务器，也就不会进日志。
    const links = (hosts.length > 0 ? hosts : ['127.0.0.1']).map((host) => `http://${host}:${port()}/join#${code}`)
    return { links, expiresAt: expiresAt.toISOString() }
  }

  async function find(id: string) {
    const user = await db.user.findUnique({ where: { id } })
    if (!user) throw notFound('成员')
    return user
  }

  mount(app, api.members, async () => {
    const [ownerId, users] = await Promise.all([
      readSetting(db, SETTINGS.ownerId),
      db.user.findMany({
        orderBy: { createdAt: 'asc' },
        include: {
          devices: { where: { revokedAt: null }, orderBy: { lastSeenAt: 'desc' } },
          invites: { where: { usedAt: null, expiresAt: { gt: new Date() } } },
        },
      }),
    ])
    return users.map((user) => ({
      id: user.id,
      name: user.name,
      color: user.color,
      role: user.role,
      isOwner: user.id === ownerId,
      disabled: user.disabledAt !== null,
      inviteExpiresAt: user.invites[0]?.expiresAt.toISOString() ?? null,
      devices: user.devices.map(({ id, name, lastSeenAt }) => ({ id, name, lastSeenAt: lastSeenAt.toISOString() })),
    }))
  })

  mount(app, api.createMember, async ({ body }) => {
    const color = nextColor(await db.user.count())
    const user = await db.user.create({ data: { id: newId(), ...body, color, createdAt: new Date() } })
    return invite(user.id)
  })

  mount(app, api.inviteMember, async ({ params }) => {
    const user = await find(params.id)
    if (user.disabledAt) throw new ApiError('conflict', '这个人已经停用，请先恢复')
    return invite(user.id)
  })

  mount(app, api.updateMember, async ({ params, body }) => {
    const user = await find(params.id)
    const { disabled, ...profile } = body
    const isOwner = user.id === (await readSetting(db, SETTINGS.ownerId))
    if (isOwner && (disabled || (body.role && body.role !== 'admin'))) {
      throw new ApiError('conflict', '第一位管理员不能停用，也不能改身份')
    }
    const now = new Date()
    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { ...profile, ...(disabled === undefined ? {} : { disabledAt: disabled ? now : null }) },
      })
      if (disabled) {
        await tx.device.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } })
        await tx.invite.deleteMany({ where: { userId: user.id, usedAt: null } })
      }
    })
    if (disabled) collab.signOut((session) => session.user.id === user.id)
    else await collab.refresh()
    return ok
  })

  mount(app, api.revokeDevice, async ({ params }) => {
    const revoked = await db.device.updateMany({
      where: { id: params.id, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    if (revoked.count === 0) throw notFound('这台电脑')
    collab.signOut((session) => session.deviceId === params.id)
    return ok
  })
}
