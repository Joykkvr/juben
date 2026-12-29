import { api } from '@juben/contract'
import { expect, it } from 'vitest'
import { onDisk, startTeam, tamper } from './harness.ts'
import { open, textOf, until } from './peer.ts'
import { later } from './temporary.ts'

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

// 单独放一个文件，和其他测试同时跑：这里要真的等满 10 秒。
it('写不进硬盘时，没有人再改动也会每 10 秒自动重试；人都走了的、没人开着时恢复的，也一样不丢', async () => {
  const { owner, invite, write, dataDir } = await startTeam()
  const viewer = await invite('阿青', 'viewer')
  const [script, busy, left] = [await write('开着'), await write('一直在改'), await write('写完就走')]
  const restored = await write('没人开着时恢复', '说明')
  const [first] = await owner.call(api.history, { params: { id: restored.id } })
  const editing = await open(owner, restored.id).ready()
  editing.type(0, '，后来改的')
  await editing.saved()
  editing.provider.destroy()
  const [peer, other, writer] = [
    await open(owner, script.id).ready(),
    await open(owner, busy.id).ready(),
    await open(owner, left.id).ready(),
  ]
  const saved = (id: string) => textOf(onDisk(dataDir, id).doc)

  tamper(dataDir, "CREATE TRIGGER broken BEFORE UPDATE ON script_docs BEGIN SELECT RAISE(ABORT, 'broken'); END")
  peer.type(0, '只写一次')
  await until(() => peer.last('save-failed') !== undefined, '提示保存失败')
  // 另一份剧本不停地改、不停地失败，不能耽误这几份重试。
  const typing = setInterval(() => other.type(0, '改'), 500)
  later(() => clearInterval(typing))

  // 写的人走了以后才存失败。后来有人打开看一眼又关上，内容不能跟着没了。
  writer.type(0, '走之前写的')
  await until(() => !writer.provider.hasUnsyncedChanges, '送到主机')
  writer.provider.destroy()
  await pause(500)
  const passerby = await open(viewer, left.id).ready()
  // 一打开就要知道，不能等到下一次重试。
  await until(() => passerby.last('save-failed') !== undefined, '后来的人也知道存不进去', 2_000)
  expect(passerby.text).toContain('走之前写的')
  passerby.provider.destroy()

  await owner.call(api.restoreVersion, { params: { id: first!.id } })
  await until(() => other.messages.filter(({ t }) => t === 'save-failed').length >= 2, '一直在改的也失败', 8_000)
  tamper(dataDir, 'DROP TRIGGER broken')
  expect([saved(left.id), saved(restored.id)]).toEqual([
    expect.not.stringContaining('走之前'),
    expect.stringContaining('后来改的'),
  ])

  await until(() => peer.messages.at(-1)!.t === 'saved', '自动补存', 11_000)
  await until(() => saved(left.id).includes('走之前写的'), '人走了的也补存', 11_000)
  await until(() => !saved(restored.id).includes('后来改的'), '恢复的也补存', 11_000)
  expect(saved(script.id)).toContain('只写一次')
}, 30_000)
