import { api } from '@juben/contract'
import { expect, it } from 'vitest'
import { OWNER_KEY, startHost, startTeam, tamper } from './harness.ts'

const deviceName = '电脑'
const codeOf = (invite: { links: string[] }) => invite.links[0]!.split('#')[1]!

it('没设置过的主机要先填团队名和名字，设置后就是第一位管理员', async () => {
  const { owner, enter } = await startHost()
  const health = async () => (await (await owner.fetch('/health')).json()) as { teamName: string | null }
  expect((await health()).teamName).toBeNull()
  await expect(owner.call(api.owner, { body: { key: OWNER_KEY, deviceName } })).rejects.toMatchObject({
    code: 'invalid',
  })
  expect(await enter()).toMatchObject({ teamName: '青禾', user: { name: '老张', role: 'admin' } })
  expect((await health()).teamName).toBe('青禾')
})

it('本机链接不对就进不去；设置过之后再打开，仍是第一位管理员，也不会多出电脑', async () => {
  const { owner, enter, computer } = await startHost()
  await expect(owner.call(api.owner, { body: { key: 'x', deviceName } })).rejects.toMatchObject({ code: 'forbidden' })
  await enter()
  await owner.call(api.owner, { body: { key: OWNER_KEY, deviceName } })
  const again = await computer().call(api.owner, {
    body: { key: OWNER_KEY, deviceName, setup: { teamName: '别的', name: '别人' } },
  })
  expect(again).toMatchObject({ teamName: '青禾', user: { name: '老张' } })
  const [me] = await owner.call(api.members)
  expect(me).toMatchObject({ isOwner: true, devices: [{ name: '电脑' }, { name: '主机' }] })
})

it('邀请码只能用一次，加入后自动登录', async () => {
  const { owner, enter, computer } = await startHost()
  await enter()
  const code = codeOf(await owner.call(api.createMember, { body: { name: '小林', role: 'editor' } }))
  const lin = computer()
  await expect(lin.call(api.me)).rejects.toMatchObject({ code: 'unauthorized' })
  await lin.call(api.join, { body: { code, deviceName } })
  expect((await lin.call(api.me)).user).toMatchObject({ name: '小林', role: 'editor' })
  await expect(computer().call(api.join, { body: { code, deviceName } })).rejects.toMatchObject({
    code: 'invite_expired',
    message: '这个邀请码已经用过了，请管理员再发一个',
  })
})

it('邀请码七天内有效，过期后说明原因', async () => {
  const { owner, enter, computer, dataDir } = await startHost()
  await enter()
  const invite = await owner.call(api.createMember, { body: { name: '小林', role: 'editor' } })
  expect((Date.parse(invite.expiresAt) - Date.now()) / 86_400_000).toBeCloseTo(7, 2)
  tamper(dataDir, 'UPDATE invites SET expires_at = created_at')
  await expect(computer().call(api.join, { body: { code: codeOf(invite), deviceName } })).rejects.toMatchObject({
    code: 'invite_expired',
    message: '这个邀请码过期了，请管理员再发一个',
  })
})

it('两台电脑同时用一个邀请码，只有一台能加入', async () => {
  const { owner, enter, computer } = await startHost()
  await enter()
  const code = codeOf(await owner.call(api.createMember, { body: { name: '小林', role: 'editor' } }))
  const results = await Promise.allSettled(
    [1, 2, 3].map(() => computer().call(api.join, { body: { code, deviceName } })),
  )
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
})

it('再发一个邀请码，之前没用的就作废', async () => {
  const { owner, enter, computer } = await startHost()
  await enter()
  const first = codeOf(await owner.call(api.createMember, { body: { name: '小林', role: 'editor' } }))
  const lin = (await owner.call(api.members)).find((member) => member.name === '小林')!
  const second = codeOf(await owner.call(api.inviteMember, { params: { id: lin.id } }))
  await expect(computer().call(api.join, { body: { code: first, deviceName } })).rejects.toMatchObject({
    code: 'not_found',
  })
  await computer().call(api.join, { body: { code: second, deviceName } })
})

it('只有管理员能管理成员，第一位管理员不能停用或降级', async () => {
  const { owner, enter, invite } = await startHost()
  const me = await enter()
  const editor = await invite('小林', 'editor')
  await expect(editor.call(api.members)).rejects.toMatchObject({ code: 'forbidden' })
  const admin = await invite('阿青', 'admin')
  for (const body of [{ disabled: true }, { role: 'viewer' as const }]) {
    await expect(admin.call(api.updateMember, { params: { id: me.user.id }, body })).rejects.toMatchObject({
      code: 'conflict',
    })
  }
  expect((await owner.call(api.me)).user.role).toBe('admin')
})

it('停用后所有电脑都退出，恢复后要重新邀请；也能只让一台电脑退出', async () => {
  const { owner, enter, invite } = await startHost()
  await enter()
  const lin = await invite('小林', 'editor')
  const member = async () => (await owner.call(api.members)).find((item) => item.name === '小林')!
  const { id, devices } = await member()
  await owner.call(api.revokeDevice, { params: { id: devices[0]!.id } })
  await expect(lin.call(api.me)).rejects.toMatchObject({ code: 'unauthorized' })

  const code = codeOf(await owner.call(api.inviteMember, { params: { id } }))
  await lin.call(api.join, { body: { code, deviceName } })
  await owner.call(api.updateMember, { params: { id }, body: { disabled: true } })
  await expect(lin.call(api.me)).rejects.toMatchObject({ code: 'unauthorized' })
  await owner.call(api.updateMember, { params: { id }, body: { disabled: false } })
  await expect(lin.call(api.me)).rejects.toMatchObject({ code: 'unauthorized' })
  expect(await member()).toMatchObject({ disabled: false, devices: [] })
})

it('别的网站发来的修改请求会被拒绝', async () => {
  const { owner, enter } = await startHost()
  await enter()
  const forged = await owner.fetch('/api/members', {
    method: 'POST',
    headers: { origin: 'http://evil.example', 'content-type': 'application/json' },
    body: JSON.stringify({ name: '假的', role: 'admin' }),
  })
  expect(forged.status).toBe(403)
  expect(await owner.call(api.members)).toHaveLength(1)
})

it('谁都能改自己的名字，别的改不了', async () => {
  const { owner, invite } = await startTeam()
  const zhou = await invite('小周', 'viewer')
  const renamed = await zhou.call(api.updateMe, { body: { name: ' 周周 ', role: 'admin' } as { name: string } })
  expect(renamed.user).toMatchObject({ name: '周周', role: 'viewer' })
  expect(await zhou.call(api.me)).toEqual(renamed)
  expect((await owner.call(api.members)).map(({ name, role }) => [name, role])).toEqual([
    ['老张', 'admin'],
    ['周周', 'viewer'],
  ])
  await expect(zhou.call(api.updateMe, { body: { name: '  ' } })).rejects.toMatchObject({ code: 'invalid' })
})
