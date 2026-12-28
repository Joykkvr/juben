import { api, documentName, paths } from '@juben/contract'
import { contentOf, FORMAT_VERSION, readScriptDoc } from '@juben/script'
import { expect, it } from 'vitest'
import { WebSocket } from 'ws'
import * as Y from 'yjs'
import { onDisk, startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import type { Peer } from './peer.ts'
import { open, textOf, until } from './peer.ts'
import { later } from './temporary.ts'

const SHOTS = '## A · 室内\n\n**1（2.0s）** 门开了。\n\n**2（3.0s）** 他走出来。'

const shot = (peer: Peer, index: number) => contentOf(peer.doc).get(index) as Y.XmlElement
const field = (peer: Peer, index: number) => shot(peer, index).get(0) as Y.XmlElement
const same = (a: Peer, b: Peer) => until(() => a.text === b.text, '两边内容一致')

it('两个人同时在同一镜里各写 200 字，一个字都不少', async () => {
  const { owner, invite, write, dataDir } = await startTeam()
  const script = await write('同写', SHOTS)
  const a = await open(owner, script.id).ready()
  const b = await open(await invite('小林', 'editor'), script.id).ready()
  for (let i = 0; i < 200; i++) {
    ;(field(a, 1).get(0) as Y.XmlText).insert(i, '甲')
    ;(field(b, 1).get(0) as Y.XmlText).insert(field(b, 1).get(0).length, '乙')
    if (i % 20 === 0) await new Promise((done) => setTimeout(done, 5))
  }
  await a.saved()
  await b.saved()
  await same(a, b)
  expect(a.text.match(/甲/g)).toHaveLength(200)
  expect(a.text.match(/乙/g)).toHaveLength(200)
  expect(textOf(onDisk(dataDir, script.id).doc)).toBe(a.text)
  b.type(1, '最后一笔')
  await b.saved()
  expect(await owner.call(api.script, { params: { id: script.id } })).toMatchObject({ updatedBy: '小林' })
})

it('一个人改景别，一个人改时长，两处都保留', async () => {
  const { owner, write } = await startTeam()
  const script = await write('两处', SHOTS)
  const [a, b] = [await open(owner, script.id).ready(), await open(owner, script.id).ready()]
  shot(a, 1).setAttribute('size', '特写')
  shot(b, 1).setAttribute('seconds', 4.5 as unknown as string)
  await until(
    () => String(shot(a, 1).getAttribute('seconds')) === '4.5' && shot(b, 1).getAttribute('size') === '特写',
    '互相收到',
  )
  expect(shot(a, 1).getAttributes()).toMatchObject({ size: '特写', seconds: 4.5 })
  expect(shot(b, 1).getAttributes()).toMatchObject({ size: '特写', seconds: 4.5 })
})

it('说「已保存」时，内容和镜数都已经在硬盘上', async () => {
  const { owner, write, dataDir } = await startTeam()
  const script = await write('保存', SHOTS)
  const peer = await open(owner, script.id).ready()
  expect(peer.last('saved')).toBeDefined()
  peer.doc.transact(() => {
    const copy = shot(peer, 2).clone()
    contentOf(peer.doc).push([copy])
  })
  await until(() => peer.last('dirty') !== undefined, '提示有未保存的改动')
  await peer.saved()
  expect(onDisk(dataDir, script.id).shotCount).toBe(3)
})

it('保存时给重复的编号换新，开着的窗口同步更新', async () => {
  const { owner, write } = await startTeam()
  const script = await write('重复', SHOTS)
  const [a, b] = [await open(owner, script.id).ready(), await open(owner, script.id).ready()]
  const ids = (peer: Peer) => [1, 2, 3].map((index) => shot(peer, index).getAttribute('id'))
  const first = shot(a, 1).getAttribute('id')
  contentOf(a.doc).push([shot(a, 1).clone()])
  await same(a, b)
  expect(new Set(ids(b)).size).toBe(2)
  await a.saved()
  // 主机转发改动比「已保存」通知晚一点点。
  await until(() => new Set(ids(b)).size === 3, '重复的编号换新')
  expect(ids(b)[0]).toBe(first)
})

it('写不进硬盘时说明原因，恢复后自动补存', async () => {
  const { owner, write, dataDir } = await startTeam()
  const script = await write('故障', SHOTS)
  const peer = await open(owner, script.id).ready()
  tamper(dataDir, "CREATE TRIGGER broken BEFORE UPDATE ON script_docs BEGIN SELECT RAISE(ABORT, 'broken'); END")
  peer.type(2, '第一次')
  await until(() => peer.last('save-failed') !== undefined, '提示保存失败')
  expect(peer.last('save-failed')!.reason).toBe('写入主机硬盘失败')
  tamper(dataDir, 'DROP TRIGGER broken')
  peer.type(2, '第二次')
  await until(() => peer.messages.at(-1)!.t === 'saved', '补存成功')
  expect(textOf(onDisk(dataDir, script.id).doc)).toContain('第一次第二次')
})

it('只读身份绕过页面直接发改动，主机拒收', async () => {
  const { owner, invite, write } = await startTeam()
  const script = await write('只读', SHOTS)
  const reader = await open(owner, script.id).ready()
  const viewer = await open(await invite('阿青', 'viewer'), script.id).ready()
  expect(viewer.last('state')!.canEdit).toBe(false)
  viewer.type(2, '偷偷改')
  await new Promise((done) => setTimeout(done, 300))
  expect(reader.text).not.toContain('偷偷改')
})

/** 协作消息里的一段内容：前面写着长度。 */
function part(content: string | Uint8Array): number[] {
  const bytes = Buffer.from(content)
  const length: number[] = []
  for (let rest = bytes.length; ; rest >>>= 7) {
    length.push(rest < 128 ? rest : (rest & 127) | 128)
    if (rest < 128) return [...length, ...bytes]
  }
}

/** 不经过页面，自己拼消息：登录后面紧跟着一笔改动，不等主机回应。返回主机收没收下。 */
function rush(computer: Computer, scriptId: string, update: Uint8Array, format: number): Promise<boolean> {
  const url = `${computer.origin.replace('http', 'ws')}${paths.collab}?format=${format}`
  const socket = new WebSocket(url, { headers: { cookie: computer.cookie, origin: computer.origin } })
  later(() => socket.terminate())
  const name = part(documentName(scriptId))
  socket.on('open', () => {
    socket.send(Uint8Array.from([...name, 2, 0, ...part('cookie')]))
    socket.send(Uint8Array.from([...name, 0, 2, ...part(update)]))
  })
  return new Promise((done) => {
    socket.on('message', (data: Buffer) => {
      if (data[name.length] === 8) done(data[name.length + 1] === 1)
    })
  })
}

it('登录后不等主机回应就发来的改动，不该收的照样不收', async () => {
  const { owner, invite, write, dataDir } = await startTeam()
  const [editor, viewer] = [await invite('小林', 'editor'), await invite('阿青', 'viewer')]
  const attempt = async (who: Computer, status: string, format: number) => {
    const script = await write('抢先', SHOTS)
    tamper(dataDir, 'UPDATE scripts SET status = ? WHERE id = ?', status, script.id)
    const { doc } = await open(owner, script.id).ready()
    const mine = new Y.Doc()
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(doc))
    contentOf(mine).delete(0, 1)
    return rush(who, script.id, Y.encodeStateAsUpdate(mine, Y.encodeStateVector(doc)), format)
  }
  expect(await attempt(editor, 'draft', FORMAT_VERSION)).toBe(true)
  expect(await attempt(viewer, 'draft', FORMAT_VERSION)).toBe(false)
  expect(await attempt(editor, 'approved', FORMAT_VERSION)).toBe(false)
  expect(await attempt(editor, 'draft', FORMAT_VERSION - 1)).toBe(false)
})

it('改身份立即生效，不用重新登录', async () => {
  const { owner, invite, write } = await startTeam()
  const script = await write('身份', SHOTS)
  const watcher = await open(owner, script.id).ready()
  const lin = await open(await invite('小林', 'editor'), script.id).ready()
  const id = (await owner.call(api.members)).find((member) => member.name === '小林')!.id
  const change = (role: 'viewer' | 'editor') => owner.call(api.updateMember, { params: { id }, body: { role } })

  await change('viewer')
  await until(() => lin.last('state')!.canEdit === false, '变成只读')
  lin.type(2, '降级后')
  await new Promise((done) => setTimeout(done, 200))
  expect(watcher.text).not.toContain('降级后')

  await change('editor')
  await until(() => lin.last('state')!.canEdit === true, '恢复编辑')
  expect(lin.closes).toEqual([])
})

it('剧本删到回收站后，开着的窗口立刻知道，也不能再打开', async () => {
  const { owner, write } = await startTeam()
  const script = await write('要删的')
  const peer = await open(owner, script.id).ready()
  await owner.call(api.trashScript, { params: { id: script.id } })
  await until(() => peer.last('gone') !== undefined, '收到删除通知')
  const late = open(owner, script.id)
  await until(() => late.failure !== null, '打不开')
  expect(late.failure).toBe('gone')
})

it('改名、改目标时长，正开着的人马上看到', async () => {
  const { owner, write } = await startTeam()
  const script = await write('旧名')
  const peer = await open(owner, script.id).ready()
  await owner.call(api.updateScript, { params: { id: script.id }, body: { title: '新名', defaultTarget: 12 } })
  expect(peer.last('state')).toMatchObject({ title: '新名', defaultTarget: 12, canEdit: true })
})

it('已批准的剧本，管理员打开也只能看', async () => {
  const { owner, write, dataDir } = await startTeam()
  const script = await write('定稿')
  tamper(dataDir, "UPDATE scripts SET status = 'approved' WHERE id = ?", script.id)
  expect((await open(owner, script.id).ready()).last('state')).toMatchObject({ canEdit: false })
})

it('复制时，刚改还没保存的内容也算', async () => {
  const { owner, write, dataDir } = await startTeam()
  const script = await write('原本', SHOTS)
  const peer = await open(owner, script.id).ready()
  peer.type(2, '刚写的')
  await until(() => !peer.provider.hasUnsyncedChanges, '改动送到主机')
  const copy = await owner.call(api.copyScript, { params: { id: script.id } })
  expect(textOf(onDisk(dataDir, copy.id).doc)).toContain('他走出来。刚写的')
})

it('停用后立即断开，也连不回来', async () => {
  const { owner, invite, write } = await startTeam()
  const script = await write('停用', SHOTS)
  const lin = await open(await invite('小林', 'editor'), script.id).ready()
  const id = (await owner.call(api.members)).find((member) => member.name === '小林')!.id
  await owner.call(api.updateMember, { params: { id }, body: { disabled: true } })
  await until(() => lin.closes.length >= 2, '断开后又重连失败')
  expect(lin.closes[0]).toBe(1008)
  expect(lin.provider.isSynced).toBe(false)
})

it('没登录、来源不对、地址不对，都连不上', async () => {
  const { owner, port } = await startTeam()
  const status = (path: string, headers: Record<string, string>) =>
    new Promise((done) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers })
      socket.on('unexpected-response', (_request, response) => done(response.statusCode))
      socket.on('open', () => done('连上了'))
      socket.on('error', () => {})
    })
  const { origin, cookie } = owner
  expect(await status(paths.collab, { origin })).toBe(401)
  expect(await status(paths.collab, { origin: 'http://evil.example', cookie })).toBe(403)
  expect(await status(paths.collab, { cookie })).toBe(403)
  expect(await status('/other', { origin, cookie })).toBe(404)
})

it('一份剧本坏了只影响它自己', async () => {
  const { owner, write, dataDir } = await startTeam()
  const [bad, good] = [await write('坏的', SHOTS), await write('好的', SHOTS)]
  tamper(dataDir, 'UPDATE script_docs SET state = ? WHERE script_id = ?', Buffer.from([1, 2, 3, 255]), bad.id)
  const broken = open(owner, bad.id)
  await until(() => broken.failure !== null, '提示读取失败')
  expect(broken.failure).toBe('broken')
  const missing = open(owner, '0123456789abcdef')
  await until(() => missing.failure !== null, '提示已删除')
  expect(missing.failure).toBe('gone')
  expect(readScriptDoc((await open(owner, good.id).ready()).doc).childCount).toBe(3)
})

it('格式号比主机低的旧页面只能读', async () => {
  const { owner, write } = await startTeam()
  const script = await write('旧页面', SHOTS)
  const old = await open(owner, script.id, 0).ready()
  expect(old.last('state')).toMatchObject({ canEdit: false, version: '1.0.0', format: 1 })
})

it('没人改动时，主机也按时发心跳', async () => {
  const { owner, write } = await startTeam()
  const peer = await open(owner, (await write('心跳')).id).ready()
  await until(() => peer.last('beat') !== undefined, '收到心跳', 4_000)
})
