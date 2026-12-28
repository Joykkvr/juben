import { expect, it } from 'vitest'
import { onDisk, startTeam, tamper } from './harness.ts'
import { open, textOf, until } from './peer.ts'
import { later } from './temporary.ts'

// 单独放一个文件，和其他测试同时跑：这里要真的等满 10 秒。
it('写不进硬盘时，没有人再改动也会每 10 秒自动重试', async () => {
  const { owner, write, dataDir } = await startTeam()
  const [script, busy] = [await write('故障'), await write('另一份一直在改')]
  const peer = await open(owner, script.id).ready()
  const other = await open(owner, busy.id).ready()
  tamper(dataDir, "CREATE TRIGGER broken BEFORE UPDATE ON script_docs BEGIN SELECT RAISE(ABORT, 'broken'); END")
  peer.type(0, '只写一次')
  await until(() => peer.last('save-failed') !== undefined, '提示保存失败')
  // 另一份剧本不停地改、不停地失败，不能耽误这一份重试。
  const typing = setInterval(() => other.type(0, '改'), 500)
  later(() => clearInterval(typing))
  await until(() => other.messages.filter(({ t }) => t === 'save-failed').length >= 2, '另一份也失败', 8_000)
  tamper(dataDir, 'DROP TRIGGER broken')
  await until(() => peer.messages.at(-1)!.t === 'saved', '自动补存', 9_000)
  expect(textOf(onDisk(dataDir, script.id).doc)).toContain('只写一次')
}, 20_000)
