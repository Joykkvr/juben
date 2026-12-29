import { api } from '@juben/contract'
import { contentOf, newId, readScriptDoc } from '@juben/script'
import { expect, it } from 'vitest'
import * as Y from 'yjs'
import { onDisk, slowDatabase, startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import { dial, open, textOf, until } from './peer.ts'
import { later } from './temporary.ts'

const SHOTS = '## A · 室内\n\n**1（2.0s）** 门开了。\n\n**2（3.0s）** 他走出来。'

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
const json = (doc: Y.Doc) => readScriptDoc(doc).toJSON() as unknown

async function prepare() {
  const team = await startTeam()
  const script = await team.write('送审', SHOTS)
  const on = { params: { id: script.id } }
  const { owner } = team
  const editor = await team.invite('小林', 'editor')
  const status = async () => (await owner.call(api.script, on)).status
  const history = () => owner.call(api.history, on)
  const approvals = async () => (await history()).filter((item) => item.type === 'version' && item.kind === 'approval')
  /** 批准时存下的内容。 */
  const approved = async () => {
    const [version] = await approvals()
    return (await owner.call(api.version, { params: { id: version!.id } })).doc as unknown
  }
  const submit = () => editor.call(api.submitScript, on)
  const approve = (who: Computer = owner) => who.call(api.approveScript, on)
  const disk = () => json(onDisk(team.dataDir, script.id).doc)
  return { ...team, script, on, editor, status, history, approvals, approved, submit, approve, disk }
}

/** 不停地写带编号的字，返回写到了第几个。 */
function keepTyping(peer: ReturnType<typeof open>) {
  let count = 0
  const timer = setInterval(() => peer.type(1, `〔${(count += 1)}〕`), 2)
  const stop = () => clearInterval(timer)
  later(stop)
  const more = async () => {
    const written = count
    await until(() => count > written + 30, '又写了一些')
    return count
  }
  return { stop, more }
}

it('每种变化要什么状态、什么身份都管住；谁做的都记着', async () => {
  const { owner, editor, invite, on, status, history } = await prepare()
  const viewer = await invite('阿青', 'viewer')
  const { submitScript, withdrawScript, approveScript, reopenScript } = api
  const refused = async (who: Computer, routes: (typeof submitScript)[], reason: string) => {
    for (const route of routes) await expect(who.call(route, on)).rejects.toThrow(reason)
  }
  await refused(viewer, [submitScript, withdrawScript, approveScript, reopenScript], '你的身份不能做这个操作')
  await refused(editor, [approveScript, reopenScript], '你的身份不能做这个操作')
  await refused(owner, [withdrawScript, approveScript, reopenScript], '这份剧本现在是「草稿」')

  await editor.call(submitScript, on)
  expect(await status()).toBe('review')
  await refused(owner, [submitScript, reopenScript], '这份剧本现在是「待批准」')
  await editor.call(withdrawScript, on)
  expect(await status()).toBe('draft')

  await editor.call(submitScript, on)
  await owner.call(approveScript, on)
  expect(await status()).toBe('approved')
  await refused(owner, [submitScript, withdrawScript, approveScript], '这份剧本现在是「已批准」')
  await owner.call(reopenScript, on)
  expect(await status()).toBe('draft')

  const said = (await history()).map((item) => [item.type === 'version' ? item.kind : item.action, item.by])
  expect(said).toEqual([
    ['reopen', '老张'],
    ['approval', '老张'],
    ['submit', '小林'],
    ['withdraw', '小林'],
    ['submit', '小林'],
    ['auto', '老张'],
  ])
})

it('批准的那一刻起谁也写不进来：开着的窗口 1 秒内变只读，批准版本和硬盘上的一模一样', async () => {
  slowDatabase()
  const { owner, editor, script, submit, approve, approved, approvals, disk, on } = await prepare()
  const [a, b] = [await open(owner, script.id).ready(), await open(editor, script.id).ready()]
  await submit()
  await until(() => b.last('state')!.status === 'review', '看到待批准')
  expect(b.last('state')!.canEdit).toBe(true)
  const typing = keepTyping(b)
  await typing.more()

  const start = Date.now()
  await approve()
  await until(() => [a, b].every((peer) => peer.last('state')!.status === 'approved'), '看到已批准')
  expect(Date.now() - start).toBeLessThan(1_000)
  expect([a, b].map((peer) => peer.last('state')!.canEdit)).toEqual([false, false])
  const last = await typing.more()
  typing.stop()
  await pause(300)
  const content = await approved()
  expect(content).toEqual(json(a.doc))
  expect(content).toEqual(disk())
  expect(JSON.stringify(content)).toContain('〔30〕')
  expect(JSON.stringify(content)).not.toContain(`〔${last}〕`)

  // 退回以后接着能写，批准版本还在。
  await owner.call(api.reopenScript, on)
  await until(() => a.last('state')!.canEdit, '又能写了')
  a.type(2, '再改改')
  await a.saved()
  expect(JSON.stringify(disk())).toContain('再改改')
  expect(await approvals()).toHaveLength(1)
  expect(await approved()).toEqual(content)
})

it('登录时还能写、连接还没建好剧本就批准了，也写不进来', async () => {
  slowDatabase()
  const { owner, editor, script, submit, approve, approved, disk } = await prepare()
  await submit()
  const { doc } = await open(owner, script.id).ready()
  const before = Y.encodeStateAsUpdate(doc)
  const vector = Y.encodeStateVector(doc)
  const insert = (word: string) => {
    const mine = new Y.Doc()
    Y.applyUpdate(mine, before)
    const field = (contentOf(mine).get(1) as Y.XmlElement).get(0) as Y.XmlElement
    ;(field.get(0) as Y.XmlText).insert(0, word)
    return Y.encodeStateAsUpdate(mine, vector)
  }
  // 先都连上。批准以前送一笔，批准的当中一笔接一笔地送，总有几笔正好卡在中间，批准以后再送一笔。
  const sends = await Promise.all(Array.from({ length: 80 }, () => dial(editor, script.id)))
  const answers: Promise<boolean>[] = []
  const attempt = () => {
    const answer = sends[answers.length]!(insert(`〔${answers.length}〕`))
    answers.push(answer)
    return answer
  }
  expect(await attempt()).toBe(true)
  let isOver = false
  const approving = approve().then(() => (isOver = true))
  while (answers.length < sends.length - 1 && !isOver) {
    void attempt()
    await pause(3)
  }
  await approving
  expect(await attempt()).toBe(false)
  const accepted = await Promise.all(answers)
  await pause(100)
  const content = await approved()
  expect(json(doc)).toEqual(content)
  expect(disk()).toEqual(content)
  accepted.forEach((isIn, i) => expect(JSON.stringify(content).includes(`〔${i}〕`)).toBe(isIn))
})

it.each([
  ['存不下正文', 'BEFORE UPDATE ON script_docs'],
  ['存不下记录', 'BEFORE INSERT ON script_events'],
])('批准到一半%s，就当没批准过：自动解锁，刚写的也存好', async (_, when) => {
  const { editor, script, submit, approve, approvals, status, disk, dataDir } = await prepare()
  await submit()
  const peer = await open(editor, script.id).ready()
  peer.type(1, '改过')
  tamper(dataDir, `CREATE TRIGGER broken ${when} BEGIN SELECT RAISE(ABORT, 'broken'); END`)
  await expect(approve()).rejects.toThrow('批准没有成功')
  expect(await status()).toBe('review')
  expect(await approvals()).toEqual([])
  await until(() => peer.last('state')!.canEdit, '还能写')
  tamper(dataDir, 'DROP TRIGGER broken')
  peer.type(1, '接着写')
  await until(() => JSON.stringify(disk()).includes('改过接着写'), '存好')
  await approve()
  expect(await status()).toBe('approved')
})

it('两个管理员同时批准只算一次；批准时正好有人恢复旧版本，批准的就是最后的内容', async () => {
  slowDatabase()
  const { owner, invite, script, on, submit, approve, approvals, approved, history, disk } = await prepare()
  const boss = await invite('老李', 'admin')
  const peer = await open(owner, script.id).ready()
  await submit()
  const outcomes = await Promise.allSettled([approve(), approve(boss)])
  expect(outcomes.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(await approvals()).toHaveLength(1)
  expect(peer.last('state')!.canEdit).toBe(false)

  await owner.call(api.reopenScript, on)
  peer.type(1, '改过')
  await submit()
  const first = (await history()).at(-1)!
  await Promise.allSettled([owner.call(api.restoreVersion, { params: { id: first.id } }), approve(boss)])
  await until(() => peer.last('state')!.status === 'approved', '批准')
  await pause(100)
  expect(await approved()).toEqual(disk())
  expect(json(peer.doc)).toEqual(disk())
})

it('批准以后改不了名和目标时长，删不掉，也恢复不了旧版本；还能评论', async () => {
  const { owner, editor, script, project, on, submit, approve, history, status } = await prepare()
  await submit()
  await approve()
  const why = '已批准的剧本要先退回草稿才能'
  await expect(editor.call(api.updateScript, { ...on, body: { title: '新名' } })).rejects.toThrow(`${why}修改`)
  await expect(owner.call(api.updateScript, { ...on, body: { defaultTarget: 9 } })).rejects.toThrow(`${why}修改`)
  await expect(owner.call(api.trashScript, on)).rejects.toThrow(`${why}删除`)
  await expect(owner.call(api.trashProject, { params: { id: project.id } })).rejects.toThrow('里面有 1 份已批准的剧本')
  const first = (await history()).at(-1)!
  await expect(owner.call(api.restoreVersion, { params: { id: first.id } })).rejects.toThrow(`${why}恢复`)
  await editor.call(api.createComment, {
    ...on,
    body: { id: newId(), blockId: '0123456789abcdef', quote: '', body: '很好' },
  })
  expect(await owner.call(api.comments, on)).toHaveLength(1)
  expect(await status()).toBe('approved')

  // 没有人开着时打开，也是只读的。
  const late = await open(editor, script.id).ready()
  expect(late.last('state')).toMatchObject({ canEdit: false, status: 'approved' })
  late.type(1, '偷偷改')
  await pause(200)
  expect(textOf((await open(owner, script.id).ready()).doc)).not.toContain('偷偷改')
})
