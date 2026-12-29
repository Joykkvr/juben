import { api } from '@juben/contract'
import type { Role } from '@juben/contract'
import { expect, it, vi } from 'vitest'
import { lanAddresses } from '../src/members/addresses.ts'
import { startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import { open, until } from './peer.ts'
import { later } from './temporary.ts'

/** 加入以后打开着 Plume，停在项目列表里。 */
async function arrive(host: Awaited<ReturnType<typeof startTeam>>, name: string, role: Role = 'editor') {
  const computer = await host.invite(name, role)
  await computer.call(api.me)
  return computer
}
const statusOf = (computer: Computer) => computer.call(api.hostStatus)
const namesOnline = async (computer: Computer) => (await statusOf(computer)).online.map(({ name }) => name)

it('管理员能看到地址、谁开着哪份剧本、最近一次保存和剩余空间', async () => {
  const host = await startTeam()
  const { owner, write, dataDir, port } = host
  const first = await write('第一集')
  const second = await write('第二集')
  const lin = await arrive(host, '小林')
  await arrive(host, '阿青', 'viewer')
  const peer = await open(lin, first.id).ready()
  await open(lin, second.id).ready()
  peer.type(0, '开场')
  await peer.saved()

  const status = await statusOf(owner)
  expect(status.addresses).toEqual(lanAddresses().map((address) => `http://${address}:${port}`))
  expect(status.online).toMatchObject([
    { name: '老张', scripts: [] },
    { name: '小林', scripts: ['第一集', '第二集'] },
    { name: '阿青', scripts: [] },
  ])
  expect(status.lastSave).toEqual({ title: '第一集', at: peer.last('saved')!.at })
  expect(status.unsaved).toEqual([])
  expect(status.disk.directory).toBe(dataDir)
  expect(status.disk.freeBytes).toBeGreaterThan(0)
  expect(status.disk.totalBytes).toBeGreaterThan(status.disk.freeBytes)
})

it('还没有剧本时，没有最近一次保存', async () => {
  const { owner } = await startTeam()
  expect((await statusOf(owner)).lastSave).toBeNull()
})

it('只有管理员能看', async () => {
  const host = await startTeam()
  for (const role of ['editor', 'viewer'] as const) {
    await expect(statusOf(await arrive(host, '小林', role))).rejects.toMatchObject({ code: 'forbidden' })
  }
  expect(await namesOnline(await arrive(host, '阿青', 'admin'))).toContain('阿青')
})

it('切到后台的窗口最慢两分钟来一次，还算在线；关掉的过两分半钟就不算，正开着剧本的一直算', async () => {
  const host = await startTeam()
  const { owner, write } = host
  const script = await write('第一集')
  await arrive(host, '小林')
  await open(await arrive(host, '阿青'), script.id).ready()
  const now = Date.now()
  vi.useFakeTimers({ toFake: ['Date'], now })
  later(() => void vi.useRealTimers())
  vi.setSystemTime(now + 125_000)
  expect(await namesOnline(owner)).toEqual(['老张', '小林', '阿青'])
  vi.setSystemTime(now + 155_000)
  expect(await namesOnline(owner)).toEqual(['老张', '阿青'])
})

it('停用的人、被退出的电脑，马上就不算在线', async () => {
  const host = await startTeam()
  const { owner, write } = host
  const script = await write('第一集')
  await arrive(host, '小林')
  await open(await arrive(host, '阿青'), script.id).ready()
  expect(await namesOnline(owner)).toEqual(['老张', '小林', '阿青'])
  const [, lin, qing] = await owner.call(api.members)
  await owner.call(api.revokeDevice, { params: { id: lin!.devices[0]!.id } })
  expect(await namesOnline(owner)).toEqual(['老张', '阿青'])
  await owner.call(api.updateMember, { params: { id: qing!.id }, body: { disabled: true } })
  expect(await namesOnline(owner)).toEqual(['老张'])
})

it('有剧本存不进硬盘时，说明是哪份、什么原因；存好以后就没有了', async () => {
  const { owner, write, dataDir } = await startTeam()
  await write('没人动的')
  const script = await write('第一集')
  const peer = await open(owner, script.id).ready()
  tamper(dataDir, "CREATE TRIGGER broken BEFORE UPDATE ON script_docs BEGIN SELECT RAISE(ABORT, 'broken'); END")
  peer.type(0, '写')
  await until(() => peer.last('save-failed') !== undefined, '提示保存失败')
  expect((await statusOf(owner)).unsaved).toEqual([{ id: script.id, title: '第一集', reason: '写入主机硬盘失败' }])
  tamper(dataDir, 'DROP TRIGGER broken')
  peer.type(0, '再写')
  await peer.saved()
  expect((await statusOf(owner)).unsaved).toEqual([])
})
