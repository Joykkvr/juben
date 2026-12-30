import { randomBytes } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { api } from '@juben/contract'
import { targetOf, UPGRADE_PACKAGE_PATH } from '@juben/shell'
import { buildPackage } from '@juben/shell/upgrade'
import { expect, it, vi } from 'vitest'
import { damage, startHost, startTeam, upgradeKeys } from './harness.ts'
import type { Computer } from './harness.ts'
import { temporaryDirectory } from './temporary.ts'

const HERE = targetOf(process)

async function makePackage(version: string, target = HERE, size = 1000): Promise<Buffer<ArrayBuffer>> {
  const directory = temporaryDirectory()
  const [installer, file] = [join(directory, 'installer'), join(directory, 'package')]
  writeFileSync(installer, randomBytes(size))
  await buildPackage(version, [{ target, shell: 'abcd', file: installer }], upgradeKeys.privateKey, file)
  return Buffer.from(readFileSync(file))
}
const upload = async (computer: Computer, body: Buffer<ArrayBuffer>, headers = {}) => {
  const response = await computer.fetch(UPGRADE_PACKAGE_PATH, { method: 'POST', body, headers })
  const reply = (await response.json()) as { error?: { message: string } }
  return [response.status, reply.error?.message]
}
const stored = (dataDir: string) => readdirSync(join(dataDir, 'updates'))

it('管理员放上更新包，大家都能看到、能下载，内容一字不差', async () => {
  const { owner, invite, computer } = await startTeam({ install: () => {} })
  const viewer = await invite('观众', 'viewer')
  const before = { version: '1.0.0', package: null, status: 'current', reason: null, news: null }
  expect(await viewer.call(api.upgrade)).toEqual(before)
  expect((await viewer.fetch(UPGRADE_PACKAGE_PATH)).status).toBe(404)

  // 比其他接口的上限大。
  const file = await makePackage('1.1.0', HERE, 30 * 1024 * 1024)
  expect(await upload(owner, file)).toEqual([200, undefined])
  expect(await viewer.call(api.upgrade)).toEqual({
    version: '1.0.0',
    package: { version: '1.1.0', installers: [{ target: HERE, shell: 'abcd' }] },
    status: 'ready',
    reason: null,
    news: null,
  })
  const response = await viewer.fetch(UPGRADE_PACKAGE_PATH)
  expect(response.headers.get('content-length')).toBe(String(file.length))
  expect(Buffer.from(await response.arrayBuffer()).equals(file)).toBe(true)
  expect((await computer().fetch(UPGRADE_PACKAGE_PATH)).status).toBe(401)
})

it('只有管理员能放更新包、能点更新，从别的网页发来的不收', async () => {
  const { owner, invite, computer, dataDir } = await startTeam({ install: () => {} })
  const editor = await invite('小林', 'editor')
  const file = await makePackage('1.1.0')
  expect((await upload(editor, file))[0]).toBe(403)
  expect((await upload(computer(), file))[0]).toBe(401)
  expect((await upload(owner, file, { origin: 'http://evil.example' }))[0]).toBe(403)
  expect(stored(dataDir)).toEqual([])
  await expect(editor.call(api.installUpgrade)).rejects.toThrow('你的身份不能做这个操作')
})

it('有问题的更新包不收，原来放好的还在', async () => {
  const { owner, dataDir } = await startTeam({ install: () => {} })
  await upload(owner, await makePackage('1.1.0'))
  const changed = await makePackage('1.2.0')
  changed[changed.length - 1]! ^= 1
  expect(await upload(owner, changed)).toEqual([400, '更新包里的安装包和清单对不上，不能安装'])
  expect(await upload(owner, Buffer.from('随便一个文件，不是更新包'))).toEqual([400, '这个文件不是 Plume 的更新包'])
  expect(await upload(owner, await makePackage('0.9.0'))).toEqual([400, '这个更新包是 0.9.0，比主机现在的 1.0.0 还旧'])
  expect((await owner.call(api.upgrade)).package?.version).toBe('1.1.0')
  expect(stored(dataDir)).toHaveLength(1)

  await upload(owner, await makePackage('1.3.0'))
  expect((await owner.call(api.upgrade)).package?.version).toBe('1.3.0')
  expect(stored(dataDir)).toHaveLength(1)
})

it('剧本数据有损坏的地方时先不更新：现在还能用，换成新版会启动不了', async () => {
  const { dataDir, write, close } = await startTeam()
  await write('第一集')
  await close()
  damage(join(dataDir, 'plume.db'), 'versions')
  const install = vi.fn()
  const { owner, enter } = await startHost(dataDir, { install })
  await enter()
  await upload(owner, await makePackage('1.1.0'))
  await expect(owner.call(api.installUpgrade)).rejects.toThrow('剧本数据有损坏的地方')
  expect(install).not.toHaveBeenCalled()
  expect((await owner.call(api.upgrade)).status).toBe('ready')
})

it('点更新就交给外壳去装；没装成时说明原因，可以再试', async () => {
  const install = vi.fn()
  const { owner, installFailed, dataDir } = await startTeam({ install })
  await expect(owner.call(api.installUpgrade)).rejects.toThrow('主机已经是最新的了')
  await upload(owner, await makePackage('1.1.0'))
  expect(await owner.call(api.installUpgrade)).toMatchObject({ status: 'installing' })
  await owner.call(api.installUpgrade)
  expect(install.mock.calls).toEqual([[join(dataDir, 'updates', stored(dataDir)[0]!)]])
  expect((await upload(owner, await makePackage('1.2.0')))[0]).toBe(409)

  installFailed('没有权限替换旧的应用')
  expect(await owner.call(api.upgrade)).toMatchObject({ status: 'ready', reason: '没有权限替换旧的应用' })
  expect(await owner.call(api.installUpgrade)).toMatchObject({ status: 'installing', reason: null })
})

it('自己装不了时说明原因：不是由应用启动的，或者没有适合这台电脑的安装包', async () => {
  const plain = await startTeam()
  await upload(plain.owner, await makePackage('1.1.0'))
  expect(await plain.owner.call(api.upgrade)).toMatchObject({
    status: 'blocked',
    reason: '主机不是用 Plume 应用打开的，请在那台电脑上手动换成新版。',
  })
  await expect(plain.owner.call(api.installUpgrade)).rejects.toThrow('不是用 Plume 应用打开的')

  const app = await startTeam({ install: () => {} })
  await upload(app.owner, await makePackage('1.1.0', 'other-computer'))
  expect(await app.owner.call(api.upgrade)).toMatchObject({
    status: 'blocked',
    reason: '更新包里没有适合主机那台电脑的安装包。',
  })
})

it('更新以后更新包还在，留给其他人的应用；比主机旧了就清掉，没传完的也清掉', async () => {
  const { owner, dataDir, close } = await startTeam({ install: () => {} })
  await upload(owner, await makePackage('1.1.0'))
  await close()
  writeFileSync(join(dataDir, 'updates', 'half.upgrade.part'), '传到一半')

  const upgraded = await startHost(dataDir, { version: '1.1.0', install: () => {} })
  upgraded.owner.cookie = owner.cookie
  expect(await upgraded.owner.call(api.upgrade)).toMatchObject({
    version: '1.1.0',
    package: { version: '1.1.0' },
    status: 'current',
  })
  expect(stored(dataDir)).toHaveLength(1)
  await upgraded.close()

  const newer = await startHost(dataDir, { version: '1.10.0', install: () => {} })
  newer.owner.cookie = owner.cookie
  expect((await newer.owner.call(api.upgrade)).package).toBeNull()
  expect(stored(dataDir)).toEqual([])
})
