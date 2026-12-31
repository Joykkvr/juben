import { request } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import { AGENT_TOOLS, api } from '@juben/contract'
import type { HistoryItem } from '@juben/contract'
import type { NewPiece, Piece } from '@juben/script'
import { newId } from '@juben/script'
import { describe, expect, it, vi } from 'vitest'
import { Collab } from '../src/collab/collab.ts'
import { connect, knock, lanAddress, turnOn } from './agent.ts'
import { filesHolding, inLogs, onDisk, slowDatabase, startHost, startTeam } from './harness.ts'
import { open, textOf, until } from './peer.ts'
import { later } from './temporary.ts'

const BOARD = `# 出游

小熊在拆快递。

## A · 厨房

**1（5s · 近景）**
柜门开了一条缝。

**2（4s · 全景）**
灯灭了。
`

interface ScriptRead {
  id: string
  title: string
  project: string
  status: string
  canEdit: boolean
  version: string
  url: string
  blocks: Piece[]
  comments: { block: string; quote: string; by: string; text: string; replies: string[] }[]
}
interface Edited {
  version: string
  added: string[][]
  segments: { id: string; title: string; targetSeconds: number; totalSeconds: number }[]
}

/** 有一份剧本、开着 Agent 连接的团队，和一个连上来的 Agent。 */
async function startAgent(markdown = BOARD) {
  const team = await startTeam()
  const script = await team.write('出游', markdown)
  const key = await turnOn(team.owner)
  const { use, client } = await connect(team.port, key)
  const read = () => use<ScriptRead>('read_script', { scriptId: script.id })
  const edit = (version: string, change: object) =>
    use<Edited>('edit_script', { scriptId: script.id, version, ...change })
  const versions = async () =>
    (await team.owner.call(api.history, { params: { id: script.id } })).filter(
      (item): item is Extract<HistoryItem, { type: 'version' }> => item.type === 'version',
    )
  return { ...team, script, key, client, use, read, edit, versions }
}
const shots = (blocks: Piece[]) => blocks.filter(({ type }) => type === 'shot')

describe('谁能连上', () => {
  it('没打开时谁也连不上；打开后凭钥匙能连，看得出是哪个应用来过；关了再开还是同一把钥匙', async () => {
    const team = await startTeam()
    const off = await team.owner.call(api.agent)
    expect(off).toEqual({ isHere: true, isOn: false, by: null, projects: null, apps: [] })
    expect((await knock(team.port, { key: '' })).status).toBe(403)

    const key = await turnOn(team.owner)
    const { client } = await connect(team.port, key)
    expect((await client.listTools()).tools.map(({ name }) => name)).toEqual([...AGENT_TOOLS])
    const on = await team.owner.call(api.agent)
    expect(on).toMatchObject({ isHere: true, isOn: true, by: '老张', projects: null })
    expect(on.apps.map(({ id, seenAt }) => [id, seenAt !== null])).toEqual([
      ['claude-code', true],
      ['codex', false],
      ['cursor', false],
      ['trae', false],
      ['workbuddy', false],
    ])
    expect(on.apps[0]!.snippet).toBe(
      `claude mcp add --transport http -s user plume http://127.0.0.1:${team.port}/mcp/claude-code --header "Authorization: Bearer ${key}"`,
    )
    expect(JSON.parse(on.apps[3]!.snippet)).toEqual({
      mcpServers: {
        plume: { url: `http://127.0.0.1:${team.port}/mcp/trae`, headers: { Authorization: `Bearer ${key}` } },
      },
    })

    await team.owner.call(api.updateAgent, { body: { isOn: false } })
    await expect(client.listTools()).rejects.toThrow()
    const refused = await knock(team.port, { key })
    expect(refused.status).toBe(403)
    expect(refused.text).toContain('设置 → 扩展 → Agent 连接')
    expect(await turnOn(team.owner)).toBe(key)
    expect((await client.listTools()).tools).toHaveLength(AGENT_TOOLS.length)
  })

  it('新旧两种协议都能用', async () => {
    const { port, owner, write } = await startTeam()
    const script = await write('出游', BOARD)
    const key = await turnOn(owner)
    for (const [mode, protocol] of [
      ['legacy', '2025-11-25'],
      ['auto', '2026-07-28'],
    ] as const) {
      const { client, use } = await connect(port, key, 'codex', { versionNegotiation: { mode } })
      expect(client.getNegotiatedProtocolVersion()).toBe(protocol)
      const { version, blocks } = await use<ScriptRead>('read_script', { scriptId: script.id })
      const update = [{ id: blocks[1]!.id, title: protocol }]
      const done = await use<Edited>('edit_script', { scriptId: script.id, version, update })
      expect(done.segments).toMatchObject([{ title: protocol }])
      await expect(use('edit_script', { scriptId: script.id, version, update })).rejects.toThrow('刚被别人改过')
    }
  })

  it('钥匙不对、Host 不是本机、别的网页发来的、不认识的应用都拒绝', async () => {
    const { port, owner } = await startTeam()
    const key = await turnOn(owner)
    const status = async (more: Partial<Parameters<typeof knock>[1]>) => (await knock(port, { key, ...more })).status
    expect(await status({})).toBe(200)
    expect(await status({ headers: { host: 'localhost:5190' } })).toBe(200)
    expect(await status({ key: `${key}x` })).toBe(403)
    expect(await status({ headers: { authorization: '' } })).toBe(403)
    expect(await status({ headers: { host: 'evil.example' } })).toBe(403)
    expect(await status({ headers: { host: '192.168.1.10:5190' } })).toBe(403)
    expect(await status({ headers: { origin: 'https://evil.example' } })).toBe(403)
    expect(await status({ app: 'other' })).toBe(404)
  })

  it('内容太大的不收', async () => {
    const { port, owner } = await startTeam()
    const key = await turnOn(owner)
    const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json' }
    const reply = await fetch(`http://127.0.0.1:${port}/mcp/codex`, {
      method: 'POST',
      headers: { ...headers, accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ words: '字'.repeat(2_000_000) }),
    })
    expect(reply.status).toBe(413)
  })

  it.skipIf(!lanAddress())('别的电脑拿着钥匙也连不上，在那里看不到钥匙，也不能改', async () => {
    const { port, owner } = await startTeam()
    const key = await turnOn(owner)
    const from = lanAddress()
    expect((await knock(port, { key, from })).status).toBe(403)

    const ask = (method: string, path: string, body?: object) =>
      new Promise<{ status: number; body: unknown }>((done, fail) => {
        const headers = { cookie: owner.cookie, origin: owner.origin, 'content-type': 'application/json' }
        const asking = request({ host: '127.0.0.1', port, localAddress: from, method, path, headers }, (reply) => {
          let text = ''
          reply.setEncoding('utf8').on('data', (chunk: string) => (text += chunk))
          reply.on('end', () => done({ status: reply.statusCode!, body: JSON.parse(text) as unknown }))
        })
        asking.on('error', fail)
        asking.end(body && JSON.stringify(body))
      })
    const seen = await ask('GET', '/api/agent')
    expect(seen.body).toEqual({ isHere: false, isOn: true, by: '老张', projects: null, apps: [] })
    for (const [method, path] of [
      ['PATCH', '/api/agent'],
      ['POST', '/api/agent/apps/codex'],
    ] as const) {
      const refused = await ask(method, path, { isOn: false })
      expect(refused.status).toBe(403)
      expect(JSON.stringify(refused.body)).toContain('主机那台电脑')
    }
    expect((await owner.call(api.agent)).isOn).toBe(true)
  })

  it('只有管理员能看能开；打开的人停用了就都连不上，换个人打开，改的算新的人的', async () => {
    const { port, owner, invite, write } = await startTeam()
    const editor = await invite('小林', 'editor')
    await expect(editor.call(api.agent)).rejects.toThrow('你的身份不能做这个操作')
    const admin = await invite('阿梅', 'admin')
    const key = await turnOn(admin)
    const { use } = await connect(port, key)
    expect((await owner.call(api.agent)).by).toBe('阿梅')
    await use('list_projects')

    const { id } = (await owner.call(api.members)).find(({ name }) => name === '阿梅')!
    await owner.call(api.updateMember, { params: { id }, body: { disabled: true } })
    await expect(use('list_projects')).rejects.toThrow()
    expect(await owner.call(api.agent)).toMatchObject({ isOn: false, by: null, apps: [] })

    expect(await turnOn(owner)).toBe(key)
    const script = await write('出游', BOARD)
    const { version, blocks } = await use<ScriptRead>('read_script', { scriptId: script.id })
    await use('edit_script', { scriptId: script.id, version, remove: [blocks[0]!.id] })
    expect((await owner.call(api.script, { params: { id: script.id } })).updatedBy).toBe('老张')
  })

  it('打开的人变成只能看以后，Agent 也只能看', async () => {
    const { port, owner, invite, write, project } = await startTeam()
    const admin = await invite('阿梅', 'admin')
    const script = await write('出游', BOARD)
    const { use } = await connect(port, await turnOn(admin))
    const { id } = (await owner.call(api.members)).find(({ name }) => name === '阿梅')!
    await owner.call(api.updateMember, { params: { id }, body: { role: 'viewer' } })
    const { version, canEdit } = await use<ScriptRead>('read_script', { scriptId: script.id })
    expect(canEdit).toBe(false)
    await expect(use('edit_script', { scriptId: script.id, version, remove: [] })).rejects.toThrow('只能看')
    await expect(use('create_script', { projectId: project.id, title: '新的', blocks: [] })).rejects.toThrow('只能看')
  })

  it('钥匙只在放密钥的文件里，数据库、备份和日志里都没有；主机重启以后照样能用', async () => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {})
    later(() => logs.mockRestore())
    const { port, owner, dataDir, close } = await startTeam()
    const key = await turnOn(owner)
    const { use } = await connect(port, key)
    await use('list_projects')
    await knock(port, { key: `${key}x` })
    await owner.call(api.backUp)
    while ((await owner.call(api.hostStatus)).backup.last === null) await wait(10)
    await close()
    expect(filesHolding(dataDir, 'SQLite format 3').some((file) => file.endsWith('.db.gz'))).toBe(true)
    expect(filesHolding(dataDir, key).map((file) => file.slice(dataDir.length + 1))).toEqual(['secrets.json'])
    expect(inLogs(logs.mock.calls)).not.toContain(key)

    const again = await startHost(dataDir)
    const { client } = await connect(again.port, key)
    expect((await client.listTools()).tools).toHaveLength(AGENT_TOOLS.length)
  })
})

describe('读剧本', () => {
  it('项目、剧本、正文和没解决的评论都读得到', async () => {
    const { owner, script, project, use, read, port } = await startAgent()
    const [first] = (await read()).blocks
    const thread = { id: newId(), blockId: first!.id, quote: '小熊在拆快递。', body: '拆的是什么？' }
    await owner.call(api.createComment, { params: { id: script.id }, body: thread })
    await owner.call(api.replyComment, { params: { id: thread.id }, body: { id: newId(), body: '一箱贺卡。' } })
    const solved = { id: newId(), blockId: first!.id, quote: '', body: '改好了' }
    await owner.call(api.createComment, { params: { id: script.id }, body: solved })
    await owner.call(api.resolveComment, { params: { id: solved.id }, body: { resolved: true } })

    expect(await use('list_projects')).toEqual([{ id: project.id, name: '线上出游', scripts: 1 }])
    expect(await use('list_scripts')).toMatchObject([
      { id: script.id, title: '出游', project: '线上出游', status: 'draft', segments: 1, shots: 2, totalSeconds: 9 },
    ])
    expect(await read()).toMatchObject({
      id: script.id,
      title: '出游',
      project: '线上出游',
      status: 'draft',
      canEdit: true,
      targetSeconds: 15,
      url: `http://127.0.0.1:${port}/scripts/${script.id}`,
      blocks: [
        { type: 'text', markdown: '小熊在拆快递。' },
        { type: 'segment', title: 'A · 厨房', targetSeconds: 15, totalSeconds: 9 },
        { type: 'shot', no: 1, seconds: 5, size: '近景', visual: '柜门开了一条缝。' },
        { type: 'shot', no: 2, seconds: 4, size: '全景', visual: '灯灭了。' },
      ],
      comments: [
        { block: first!.id, quote: '小熊在拆快递。', by: '老张', text: '拆的是什么？', replies: ['老张：一箱贺卡。'] },
      ],
    })
  })

  const paragraphs = Array.from({ length: 200 }, (_, i) => `第 ${i + 1} 段：${'一只爪子慢慢伸出来。'.repeat(10)}`)

  it('太长的分几次给，接起来正好是全部', async () => {
    const { use, script } = await startAgent(paragraphs.join('\n\n---\n\n'))
    const pages: Piece[][] = []
    let from: string | undefined
    do {
      const args = { scriptId: script.id, ...(from && { from }) }
      const page = await use<ScriptRead & { next?: string }>('read_script', args)
      pages.push(page.blocks)
      from = page.next
    } while (from)
    expect(pages.length).toBeGreaterThan(1)
    expect(pages.every((page) => JSON.stringify(page).length < 13_000)).toBe(true)
    // 分隔线没有编号，没法从它开始接着读，所以跟着前面的一起给。
    expect(pages.slice(0, -1).every((page) => page.at(-1)!.id === '')).toBe(true)
    const all = pages.flat().map(({ markdown }) => markdown)
    expect(all).toEqual(paragraphs.flatMap((text, i) => (i === 0 ? [text] : ['---', text])))
    await expect(use('read_script', { scriptId: script.id, from: '没有这个' })).rejects.toThrow('从头读一遍')
  })

  it('分几次读，中间别人改了前面读过的，要改那里就得重新读', async () => {
    const { owner, script, use, edit } = await startAgent(paragraphs.join('\n\n'))
    const first = await use<ScriptRead & { next: string }>('read_script', { scriptId: script.id })
    const window = await open(owner, script.id).ready()
    window.type(0, '别人写的。')
    await until(() => !window.provider.hasUnsyncedChanges, '送到主机')
    const { version, blocks } = await use<ScriptRead>('read_script', { scriptId: script.id, from: first.next })
    const change = (id: string) => edit(version, { update: [{ id, markdown: '换掉。' }] })
    await expect(change(first.blocks[0]!.id)).rejects.toThrow('刚被别人改过')
    await change(blocks[0]!.id)
  })

  it('按名字找；有人正开着时，读到的是刚写的', async () => {
    const { owner, write, script, use, read } = await startAgent()
    await write('雪天', BOARD)
    expect(await use('list_scripts', { title: '出' })).toMatchObject([{ id: script.id }])
    expect(await use('list_scripts', { title: '没有这个' })).toEqual([])
    const window = await open(owner, script.id).ready()
    window.type(0, '是一箱贺卡。')
    await until(() => !window.provider.hasUnsyncedChanges, '送到主机')
    expect((await read()).blocks[0]!.markdown).toBe('小熊在拆快递。是一箱贺卡。')
  })

  it('只让看几个项目时，别的项目看不见，也写不进去；勾着的项目删掉了，不会变成全部', async () => {
    const { owner, project, script, use, read } = await startAgent()
    const other = await owner.call(api.createProject, { body: { name: '保密的' } })
    const secret = await owner.call(api.createScript, { body: { projectId: other.id, title: '秘密', markdown: BOARD } })
    await owner.call(api.updateAgent, { body: { projects: [project.id] } })
    expect((await owner.call(api.agent)).projects).toEqual([project.id])
    expect(await use('list_projects')).toMatchObject([{ id: project.id }])
    expect(await use('list_scripts')).toMatchObject([{ id: script.id }])
    await expect(use('list_scripts', { projectId: other.id })).rejects.toThrow('项目不存在')
    await expect(use('read_script', { scriptId: secret.id })).rejects.toThrow('剧本不存在')
    await expect(use('create_script', { projectId: other.id, title: '新的', blocks: [] })).rejects.toThrow('项目不存在')

    const { version } = await read()
    await owner.call(api.updateAgent, { body: { projects: [other.id] } })
    await expect(use('edit_script', { scriptId: script.id, version, remove: [] })).rejects.toThrow('剧本不存在')
    await owner.call(api.trashProject, { params: { id: other.id } })
    expect(await use('list_projects')).toEqual([])
    await owner.call(api.updateAgent, { body: { projects: null } })
    expect(await use('list_projects')).toMatchObject([{ id: project.id }])
  })
})

describe('写剧本', () => {
  it('新建一份：正文、统计都对，算打开连接的人写的，以后找得回刚建好的样子', async () => {
    const { owner, use, project, port } = await startAgent()
    const blocks: NewPiece[] = [
      { type: 'text', markdown: '小故事。\n\n## 发布文案\n\n好运来了' },
      { type: 'segment', title: 'A · 厨房', targetSeconds: 12 },
      { type: 'shot', seconds: 5, size: '近景', visual: '开门。', dialogue: '小熊：谁？\n小兔：我。' },
      { type: 'shot', seconds: 7, visual: '特写，一只爪子。' },
    ]
    const made = await use<Edited & { id: string; url: string }>('create_script', {
      projectId: project.id,
      title: ' 雪天 ',
      targetSeconds: 10,
      blocks,
    })
    expect(made.url).toBe(`http://127.0.0.1:${port}/scripts/${made.id}`)
    expect(made.segments).toMatchObject([{ title: 'A · 厨房', targetSeconds: 12, totalSeconds: 12 }])
    const script = await owner.call(api.script, { params: { id: made.id } })
    expect(script).toMatchObject({
      title: '雪天',
      status: 'draft',
      defaultTarget: 10,
      segmentCount: 1,
      shotCount: 2,
      totalTenths: 120,
      updatedBy: '老张',
    })
    const read = await use<ScriptRead>('read_script', { scriptId: made.id })
    expect(read.blocks.slice(3)).toMatchObject(blocks.slice(1))
    const [version] = await owner.call(api.history, { params: { id: made.id } })
    expect(version).toMatchObject({ type: 'version', name: 'Claude Code 写的原稿' })
    // 拿着新建时给的 version 就能接着改。
    await use('edit_script', { scriptId: made.id, version: made.version, remove: [read.blocks[0]!.id] })
  })

  it('改几处，正开着的人马上看到；返回新的编号和每格的合计', async () => {
    const { owner, script, read, edit } = await startAgent()
    const window = await open(owner, script.id).ready()
    const { version, blocks } = await read()
    const [text, segment, one, two] = blocks.map(({ id }) => id)
    const done = await edit(version, {
      update: [{ id: one, seconds: 6, camera: '推近', angle: '俯拍', look: '暖光' }],
      insert: [{ after: one, pieces: [{ type: 'shot', seconds: 5, visual: '一只爪子。' }] }],
      move: [{ ids: [two], after: segment }],
      remove: [text],
    })
    expect(done.segments).toEqual([{ id: segment, title: 'A · 厨房', targetSeconds: 15, totalSeconds: 15 }])
    await until(() => window.text.includes('一只爪子。'), '窗口里看到')
    const now = await read()
    expect(now.blocks.map(({ id }) => id)).toEqual([segment, two, one, ...done.added[0]!])
    expect(now.blocks[2]).toMatchObject({ seconds: 6, visual: '柜门开了一条缝。', size: '近景' })
    expect(now.blocks[2]).toMatchObject({ camera: '推近', angle: '俯拍', look: '暖光' })
    // 改完给的 version 可以接着用。
    await edit(done.version, { update: [{ id: two, seconds: 4 }] })
  })

  it('前后各存一个版本；接着自己改的算同一次，有人写过才算新的一次', async () => {
    const { owner, read, edit, versions, script } = await startAgent()
    const names = async () => (await versions()).map(({ name }) => name)
    const first = await read()
    const [, , one, two] = first.blocks.map(({ id }) => id)
    let { version } = first
    for (const seconds of [1, 2, 3]) ({ version } = await edit(version, { update: [{ id: one, seconds }] }))
    // 改之前的和导入时的一样，已经存过了。
    expect(await names()).toEqual(['Claude Code 改的', '导入时的内容'])

    const window = await open(owner, script.id).ready()
    window.type(3, '一片黑。')
    await window.saved()
    ;({ version } = await read())
    ;({ version } = await edit(version, { update: [{ id: two, seconds: 9 }] }))
    await edit(version, { update: [{ id: two, seconds: 8 }] })
    expect(await names()).toEqual(['Claude Code 改的', 'Claude Code 改之前', 'Claude Code 改的', '导入时的内容'])
    const docs = await Promise.all(
      (await versions()).map(async ({ id }) => JSON.stringify(await owner.call(api.version, { params: { id } }))),
    )
    expect(docs.map((doc) => /"seconds":(\d+),"size":"全景"/.exec(doc)?.[1])).toEqual(['8', '4', '4', '4'])
    expect(docs.map((doc) => doc.includes('灯灭了。一片黑。'))).toEqual([true, true, false, false])
    expect((await versions()).every(({ by }) => by === '老张')).toBe(true)
  })

  it('自动存过的那个版本正好就是改之前的样子，给它补上名字，不多存一个', async () => {
    const { owner, script, read, edit, versions } = await startAgent()
    const window = await open(owner, script.id).ready()
    window.type(0, '是一箱贺卡。')
    await window.saved()
    window.provider.destroy()
    await expect.poll(async () => (await versions()).map(({ name }) => name)).toEqual([null, '导入时的内容'])
    const { version, blocks } = await read()
    await edit(version, { remove: [blocks[0]!.id] })
    const names = (await versions()).map(({ name }) => name)
    expect(names).toEqual(['Claude Code 改的', 'Claude Code 改之前', '导入时的内容'])
  })

  it('同时发来几次，都改成，版本也不乱', async () => {
    slowDatabase()
    const { read, edit, versions } = await startAgent()
    const { version, blocks } = await read()
    const [text, , one, two] = blocks.map(({ id }) => id)
    await Promise.all([
      edit(version, { update: [{ id: one, seconds: 6 }] }),
      edit(version, { update: [{ id: two, seconds: 7 }] }),
      edit(version, { remove: [text] }),
    ])
    expect((await read()).blocks.map(({ seconds }) => seconds)).toEqual([undefined, 6, 7])
    expect((await versions()).map(({ name }) => name)).toEqual(['Claude Code 改的', '导入时的内容'])
  })

  it('正在改的时候关掉主机，等它改完、回了话再关', async () => {
    slowDatabase()
    const busy = vi.spyOn(Collab.prototype, 'edit')
    later(() => busy.mockRestore())
    const { read, edit, close, dataDir, script } = await startAgent()
    const { version, blocks } = await read()
    const [text, , one] = blocks.map(({ id }) => id)
    const editing = edit(version, { remove: [text], update: [{ id: one, visual: '门关上了。' }] })
    await until(() => busy.mock.calls.length > 0, '开始改')
    await Promise.all([close(), editing])
    const left = textOf(onDisk(dataDir, script.id).doc)
    expect([left.includes('门关上了。'), left.includes('小熊在拆快递。')]).toEqual([true, false])
  })

  it('没改成的不存版本，也一处都没改', async () => {
    const { owner, script, read, edit, versions } = await startAgent()
    // 有人写过，还没有存成版本：要是动手了，就会多出一个「改之前」。
    const window = await open(owner, script.id).ready()
    window.type(0, '是一箱贺卡。')
    await window.saved()
    const before = await versions()
    const { version, blocks } = await read()
    const [, , one] = blocks.map(({ id }) => id)
    const wrong = { update: [{ id: one, seconds: 1 }], remove: ['没有这个'] }
    await expect(edit(version, wrong)).rejects.toThrow('一处都没有改：没有编号是「没有这个」的内容块')
    await expect(edit(version, { update: [{ id: one, seconds: 9999 }] })).rejects.toThrow()
    await expect(edit(version, { update: [{ id: one, visuals: '打错了' }] })).rejects.toThrow()
    expect((await read()).blocks).toEqual(blocks)
    expect(await versions()).toEqual(before)
  })

  it('读了以后别人改过那一块，就请它重读；改别的块不受影响', async () => {
    const { owner, script, read, edit } = await startAgent()
    const { version, blocks } = await read()
    const [text, , one, two] = blocks.map(({ id }) => id)
    const window = await open(owner, script.id).ready()
    window.type(2, '门外有光。')
    await until(() => !window.provider.hasUnsyncedChanges, '送到主机')
    await expect(edit(version, { update: [{ id: one, visual: '换掉' }] })).rejects.toThrow('重新用 read_script')
    await expect(edit(version, { remove: [text, one] })).rejects.toThrow(`「${one}」刚被别人改过`)
    const next = await edit(version, { update: [{ id: two, visual: '灯亮了。' }] })
    expect(shots((await read()).blocks).map(({ visual }) => visual)).toEqual(['柜门开了一条缝。门外有光。', '灯亮了。'])
    // 它还没有看到别人写的那几个字，拿着新的 version 也不能盖掉。
    await expect(edit(next.version, { update: [{ id: one, visual: '换掉' }] })).rejects.toThrow('刚被别人改过')
    await expect(edit('0123456789abcdef', { remove: [text] })).rejects.toThrow('重新用 read_script')
  })

  it('已批准的只能看，删掉的找不到', async () => {
    const { owner, script, read, edit } = await startAgent()
    const params = { id: script.id }
    const { version, blocks } = await read()
    await owner.call(api.submitScript, { params })
    await owner.call(api.approveScript, { params })
    expect(await read()).toMatchObject({ status: 'approved', canEdit: false })
    await expect(edit(version, { remove: [blocks[0]!.id] })).rejects.toThrow('退回草稿')
    await owner.call(api.reopenScript, { params })
    await owner.call(api.trashScript, { params })
    await expect(read()).rejects.toThrow('剧本不存在')
    await expect(edit(version, { remove: [blocks[0]!.id] })).rejects.toThrow('剧本不存在')
  })

  it('主机出错时只说出错了，细节写进日志', async () => {
    const { use, script } = await startAgent()
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {})
    later(() => logs.mockRestore())
    const broken = vi.spyOn(Collab.prototype, 'snapshot').mockRejectedValue(new Error('硬盘坏了 /private/x'))
    later(() => broken.mockRestore())
    await expect(use('read_script', { scriptId: script.id })).rejects.toThrow('主机出错了，请稍后再试')
    expect(inLogs(logs.mock.calls)).toContain('硬盘坏了')
  })
})
