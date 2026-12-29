import { api } from '@juben/contract'
import { newId, onRestored, readScriptDoc } from '@juben/script'
import { expect, it } from 'vitest'
import type * as Y from 'yjs'
import { onDisk, rowsLeft, startHost, startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import { open, until } from './peer.ts'
import { later } from './temporary.ts'

const SHOTS = '## A · 室内\n\n**1（2.0s）** 门开了。\n\n**2（3.0s）** 他走出来。'
const BLANK = undefined

const on = (id: string) => ({ params: { id } })
const json = (doc: Y.Doc) => readScriptDoc(doc).toJSON() as unknown

async function prepare(markdown: string | undefined = SHOTS, versionEveryMs?: number) {
  const team = await startTeam({ versionEveryMs })
  const script = await team.write('版本', markdown)
  const history = (who: Computer = team.owner) => who.call(api.history, on(script.id))
  const versions = async () => (await history()).filter((item) => item.type === 'version')
  const contentOf = async (id: string) => (await team.owner.call(api.version, on(id))).doc as unknown
  const has = (count: number, what: string) => {
    let seen = 0
    const timer = setInterval(() => void versions().then(({ length }) => (seen = length)), 100)
    return until(() => seen === count, what).finally(() => clearInterval(timer))
  }
  return { ...team, script, history, versions, contentOf, has }
}
/** 关掉窗口，等主机收尾。 */
const leave = (peer: ReturnType<typeof open>) => peer.provider.destroy()
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

it('导入和复制时存下第一个版本，空白的不存；打开看看不算修改', async () => {
  const { owner, script, write, versions, contentOf, dataDir } = await prepare()
  const [first] = await versions()
  expect(first).toMatchObject({ kind: 'auto', name: '导入时的内容', by: '老张' })
  expect(await contentOf(first!.id)).toEqual(json(onDisk(dataDir, script.id).doc))
  const copy = await owner.call(api.copyScript, on(script.id))
  expect(await owner.call(api.history, on(copy.id))).toMatchObject([{ kind: 'auto', name: '复制时的内容' }])

  const blank = await write('空白')
  const blankCopy = await owner.call(api.copyScript, on(blank.id))
  for (const { id } of [script, blank]) {
    const peer = await open(owner, id).ready()
    leave(peer)
  }
  await pause(300)
  expect(await versions()).toHaveLength(1)
  for (const { id } of [blank, blankCopy]) expect(await owner.call(api.history, on(id))).toEqual([])
  expect((await owner.call(api.script, on(script.id))).updatedAt).toBe(script.updatedAt)
})

it('改动以后隔一段时间自动存一个，记在最后写的人名下，正开着的窗口马上知道；没再改就不存', async () => {
  const { owner, invite, script, versions, has } = await prepare(SHOTS, 1_500)
  const a = await open(owner, script.id).ready()
  const b = await open(await invite('小林', 'editor'), script.id).ready()
  a.type(1, '甲')
  await a.saved()
  b.type(1, '乙')
  await has(2, '自动存一个版本')
  expect((await versions())[0]).toMatchObject({ kind: 'auto', name: null, by: '小林' })
  await until(() => a.last('history') !== undefined, '通知有新版本')
  await pause(4_000)
  expect(await versions()).toHaveLength(2)
}, 20_000)

it('最后一个能写的人离开时存一个，只读的人还开着也一样；没改过的不存', async () => {
  const { owner, invite, script, versions, contentOf, has } = await prepare()
  const viewer = await open(await invite('阿青', 'viewer'), script.id).ready()
  const editor = await invite('小林', 'editor')
  const [a, b] = [await open(owner, script.id).ready(), await open(editor, script.id).ready()]
  a.type(1, '改过')
  await until(() => b.text.includes('改过') && viewer.text.includes('改过'), '互相收到')
  leave(a)
  await pause(300)
  expect(await versions()).toHaveLength(1)
  leave(b)
  await has(2, '离开时存一个版本')
  expect(await contentOf((await versions())[0]!.id)).toEqual(json(viewer.doc))
  const again = await open(editor, script.id).ready()
  leave(again)
  await pause(300)
  expect(await versions()).toHaveLength(2)
})

it('主机正常退出时，开着的每一份都先存好版本', async () => {
  const { owner, write, dataDir, close } = await prepare()
  // 剧本要够长，存起来才要花点时间。
  const long = `## A · 室内\n\n${'**1（2.0s）** 门开了，他慢慢走出来。\n\n'.repeat(300)}`
  const scripts = await Promise.all([...'甲乙丙丁戊己庚辛'].map((title) => write(title, long)))
  const peers = await Promise.all(scripts.map(({ id }) => open(owner, id).ready()))
  for (const peer of peers) peer.type(1, '退出前写的')
  await until(() => peers.every(({ provider }) => !provider.hasUnsyncedChanges), '送到主机')
  await close()
  expect(scripts.map(({ id }) => onDisk(dataDir, id).versions)).toEqual(scripts.map(() => 2))
})

it('断电前没来得及存的，下次打开先补上，时间和人都是当时的', async () => {
  const { owner, script, dataDir, close } = await prepare()
  const peer = await open(owner, script.id).ready()
  peer.type(1, '写好的')
  await peer.saved()
  leave(peer)
  await close()
  // 内容存好了，版本没来得及存。加版本功能之前写的剧本也是这样。
  tamper(dataDir, 'DELETE FROM versions')
  const host = await startHost(dataDir)
  await host.enter()
  const back = await open(host.owner, script.id).ready()
  const [version] = await host.owner.call(api.history, on(script.id))
  const { updatedAt } = await host.owner.call(api.script, on(script.id))
  expect(version).toMatchObject({ kind: 'auto', by: '老张', at: updatedAt })
  back.type(1, '接着写')
  await back.saved()
  expect(onDisk(dataDir, script.id).versions).toBe(1)
})

it('手动存完、正文还没写进硬盘就断电：以后每次打开，不会一个接一个地补', async () => {
  const { owner, script, versions, dataDir } = await prepare()
  await owner.call(api.saveVersion, { ...on(script.id), body: { name: '断电前存的' } })
  // 版本里是内存中的新内容，硬盘上的正文还是旧的。
  tamper(dataDir, "UPDATE versions SET content = replace(content, '走出来', '跑出来') WHERE name = '断电前存的'")
  for (let i = 0; i < 3; i += 1) {
    leave(await open(owner, script.id).ready())
    await pause(200)
  }
  expect((await versions()).map(({ name }) => name)).toEqual(['断电前存的', '导入时的内容'])
})

it('随时能手动存一个并起名，内容是这一刻的；只读的人能看，不能存也不能恢复', async () => {
  const { owner, invite, script, versions, contentOf } = await prepare()
  const viewer = await invite('阿青', 'viewer')
  const peer = await open(owner, script.id).ready()
  peer.type(1, '刚写的，还没存进硬盘')
  await until(() => !peer.provider.hasUnsyncedChanges, '送到主机')
  await owner.call(api.saveVersion, { ...on(script.id), body: { name: ' 给导演看的 ' } })
  const [saved] = await versions()
  expect(saved).toMatchObject({ kind: 'manual', name: '给导演看的', by: '老张' })
  expect(await contentOf(saved!.id)).toEqual(json(peer.doc))
  await until(() => peer.last('history') !== undefined, '通知有新版本')

  expect(await viewer.call(api.history, on(script.id))).toHaveLength(2)
  await viewer.call(api.version, on(saved!.id))
  const denied = { code: 'forbidden' }
  await expect(viewer.call(api.saveVersion, { ...on(script.id), body: { name: '不行' } })).rejects.toMatchObject(denied)
  await expect(viewer.call(api.restoreVersion, on(saved!.id))).rejects.toMatchObject(denied)
  await expect(owner.call(api.saveVersion, { ...on(script.id), body: { name: ' ' } })).rejects.toThrow('版本名不能为空')
})

it('自动存的留 90 天，手动存的一直留；90 天前那一刻的样子也留着', async () => {
  const { owner, script, versions, dataDir } = await prepare()
  const save = (name: string) => owner.call(api.saveVersion, { ...on(script.id), body: { name } })
  for (const name of ['手动', '太旧', '九十一天前', '八十九天前']) await save(name)
  const days = (name: string, count: number, kind: string) =>
    tamper(
      dataDir,
      'UPDATE versions SET created_at = ?, kind = ? WHERE name = ?',
      new Date(Date.now() - count * 86_400_000).toISOString().replace('Z', '+00:00'),
      kind,
      name,
    )
  days('导入时的内容', 300, 'auto')
  days('手动', 200, 'manual')
  days('太旧', 95, 'before_restore')
  days('九十一天前', 91, 'auto')
  days('八十九天前', 89, 'auto')
  await save('现在')
  expect((await versions()).map(({ name }) => name)).toEqual(['现在', '八十九天前', '九十一天前', '手动'])
})

it('面板里还列着的过期版本也能恢复，恢复时不会把它自己清掉', async () => {
  const { owner, script, history, versions, contentOf, dataDir } = await prepare()
  const peer = await open(owner, script.id).ready()
  for (const [i, name] of ['第二天', '第三天'].entries()) {
    peer.type(1, name)
    await owner.call(api.saveVersion, { ...on(script.id), body: { name } })
    const day = new Date(Date.now() - (101 - i) * 86_400_000).toISOString().replace('Z', '+00:00')
    tamper(dataDir, "UPDATE versions SET created_at = ?, kind = 'auto' WHERE name = ?", day, name)
  }
  tamper(dataDir, "UPDATE versions SET created_at = '2020-01-01T00:00:00.000+00:00' WHERE name = '导入时的内容'")
  const oldest = (await versions()).at(-1)!
  const old = await contentOf(oldest.id)
  await owner.call(api.restoreVersion, on(oldest.id))
  await until(() => !peer.text.includes('第三天'), '换回最早的内容')
  expect(json(peer.doc)).toEqual(old)
  expect((await history())[0]).toMatchObject({ type: 'event', action: 'restore', version: oldest.id })
})

it('恢复旧版本：内容一模一样，恢复前的先存好，每个窗口都知道是谁恢复的', async () => {
  const { owner, invite, script, history, versions, contentOf, has, dataDir } = await prepare()
  const [first] = await versions()
  const a = await open(owner, script.id).ready()
  const lin = await invite('小林', 'editor')
  const b = await open(lin, script.id).ready()
  a.type(0, ' · 夜晚')
  a.type(2, '改过')
  await until(() => a.text === b.text, '两边一致')
  const before = json(a.doc)
  const told: string[] = []
  onRestored(a.doc, (by) => told.push(by))

  await lin.call(api.restoreVersion, on(first!.id))
  const old = await contentOf(first!.id)
  await until(() => told.length > 0 && a.text === b.text, '两边都恢复')
  expect(json(a.doc)).toEqual(old)
  expect(json(onDisk(dataDir, script.id).doc)).toEqual(old)
  expect(told).toEqual(['小林'])
  const [event, backup] = await history()
  expect(event).toMatchObject({ type: 'event', action: 'restore', by: '小林', version: first!.id })
  expect(backup).toMatchObject({ type: 'version', kind: 'before_restore', by: '小林' })
  expect(await contentOf(backup!.id)).toEqual(before)
  expect((await owner.call(api.script, on(script.id))).updatedBy).toBe('小林')

  // 恢复以后没再改，离开时不用再存一遍。
  leave(a)
  leave(b)
  await pause(300)
  expect(await versions()).toHaveLength(2)

  // 没有人开着时，也能把恢复前的内容换回来。
  await owner.call(api.restoreVersion, on(backup!.id))
  await has(3, '又存一个恢复前的版本')
  expect(json(onDisk(dataDir, script.id).doc)).toEqual(before)
})

it('别人不停地打字时恢复：换掉的字都在「恢复前」的版本里，一个也不丢', async () => {
  const { owner, invite, script, versions, contentOf } = await prepare()
  const [first] = await versions()
  const peer = await open(await invite('小林', 'editor'), script.id).ready()
  let count = 0
  const typing = setInterval(() => peer.type(1, `〔${(count += 1)}〕`), 2)
  later(() => clearInterval(typing))
  await until(() => count > 30, '写了一些')
  await owner.call(api.restoreVersion, on(first!.id))
  const written = count
  await until(() => count > written + 30, '接着又写了一些')
  clearInterval(typing)
  await peer.saved()
  const backup = JSON.stringify(await contentOf((await versions()).find(({ kind }) => kind === 'before_restore')!.id))
  const lost = Array.from({ length: count }, (_, i) => `〔${i + 1}〕`).filter(
    (word) => !backup.includes(word) && !peer.text.includes(word),
  )
  expect(lost).toEqual([])
  expect(backup).toContain('〔30〕')
  expect(peer.text).not.toContain('〔30〕')
  expect(peer.text).toContain(`〔${count}〕`)
})

it('已批准的要先退回草稿才能恢复；版本不在了就说明', async () => {
  const { owner, script, versions, dataDir } = await prepare()
  const [first] = await versions()
  tamper(dataDir, "UPDATE scripts SET status = 'approved'")
  await expect(owner.call(api.restoreVersion, on(first!.id))).rejects.toThrow('已批准的剧本要先退回草稿才能恢复')
  tamper(dataDir, "UPDATE scripts SET status = 'draft'")
  tamper(dataDir, 'DELETE FROM versions')
  await expect(owner.call(api.restoreVersion, on(first!.id))).rejects.toThrow('版本不存在')
  await expect(owner.call(api.version, on(first!.id))).rejects.toThrow('版本不存在')
  await owner.call(api.trashScript, on(script.id))
  await expect(owner.call(api.history, on(script.id))).rejects.toThrow('剧本不存在')
})

it('版本存不下时不影响写字和保存，也不会恢复到一半', async () => {
  const { owner, script, versions, dataDir, has } = await prepare()
  const [first] = await versions()
  tamper(dataDir, "CREATE TRIGGER broken BEFORE INSERT ON versions BEGIN SELECT RAISE(ABORT, 'broken'); END")
  const peer = await open(owner, script.id).ready()
  peer.type(1, '照样写')
  await peer.saved()
  await expect(owner.call(api.restoreVersion, on(first!.id))).rejects.toMatchObject({ code: 'internal' })
  await pause(100)
  expect(peer.text).toContain('照样写')
  leave(peer)
  await pause(300)
  tamper(dataDir, 'DROP TRIGGER broken')
  expect(await versions()).toHaveLength(1)
  await open(owner, script.id).ready()
  await has(2, '下次打开时补上')
})

it('彻底删除剧本时，版本和记录一起删掉', async () => {
  const { owner, script, versions, dataDir } = await prepare(BLANK)
  await owner.call(api.saveVersion, { ...on(script.id), body: { name: '空的也能存' } })
  await owner.call(api.restoreVersion, on((await versions())[0]!.id))
  await owner.call(api.createComment, {
    ...on(script.id),
    body: { id: newId(), blockId: '0123456789abcdef', quote: '', body: '看过了' },
  })
  await owner.call(api.trashScript, on(script.id))
  await owner.call(api.purge, { body: { type: 'script', id: script.id } })
  expect(rowsLeft(dataDir)).toEqual({ versions: 0, script_events: 0, comments: 0 })
})
