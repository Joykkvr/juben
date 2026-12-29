import { api } from '@juben/contract'
import { newId } from '@juben/script'
import Database from 'better-sqlite3'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import { open, until } from './peer.ts'

const BLOCK = '0123456789abcdef'

async function prepare() {
  const team = await startTeam()
  const script = await team.write('审稿', '## A · 室内\n\n**1（2.0s）** 门开了。')
  const params = { id: script.id }
  const people = { admin: team.owner, editor: await team.invite('小林', 'editor') }
  const viewer = await team.invite('阿青', 'viewer')
  const list = (who: Computer = team.owner) => who.call(api.comments, { params })
  const write = async (who: Computer, body: string, quote = '门开了') => {
    await who.call(api.createComment, { params, body: { id: newId(), blockId: BLOCK, quote, body } })
    return (await list()).at(-1)!.id
  }
  return { ...team, ...people, viewer, script, list, write }
}
const on = (id: string) => ({ params: { id } })
const say = (id: string, body: string) => ({ ...on(id), body: { body } })
const reply = (id: string, body: string) => ({ ...on(id), body: { id: newId(), body } })
const resolve = (id: string, resolved: boolean) => ({ ...on(id), body: { resolved } })

it('三种身份都能评论和回复，按时间先后列出，记着当时的原文', async () => {
  const { admin, editor, viewer, write, list, computer, script } = await prepare()
  const first = await write(viewer, ' 这里太快了 ')
  await write(admin, '结尾要不要留白？', '')
  await editor.call(api.replyComment, reply(first, '我加半秒'))
  await admin.call(api.replyComment, reply(first, '可以\n先这样'))
  expect(await list(viewer)).toMatchObject([
    {
      blockId: BLOCK,
      quote: '门开了',
      body: '这里太快了',
      author: { name: '阿青' },
      resolved: null,
      replies: [
        { body: '我加半秒', author: { name: '小林' } },
        { body: '可以\n先这样', author: { name: '老张' } },
      ],
    },
    { body: '结尾要不要留白？', quote: '', replies: [] },
  ])
  await expect(computer().call(api.comments, on(script.id))).rejects.toMatchObject({ code: 'unauthorized' })
  await expect(viewer.call(api.replyComment, reply(first, '  '))).rejects.toThrow('评论不能为空')
})

it('没等到回应再发一次：还是同一条，内容用后来的；不能拿别人的编号来改', async () => {
  const { admin, viewer, script, list } = await prepare()
  const comment = { id: newId(), blockId: BLOCK, quote: '门开了', body: '发了一半' }
  await viewer.call(api.createComment, { ...on(script.id), body: comment })
  await Promise.all(
    [1, 2].map(() => viewer.call(api.createComment, { ...on(script.id), body: { ...comment, body: '补完整了' } })),
  )
  const answer = { ...on(comment.id), body: { id: newId(), body: '知道了' } }
  await Promise.all([1, 2].map(() => admin.call(api.replyComment, answer)))
  const seen = [{ id: comment.id, body: '补完整了', replies: [{ id: answer.body.id, body: '知道了' }] }]
  expect(await list()).toMatchObject(seen)
  // 编号已经是别人的，就当没发过，不会改到别人写的。
  await admin.call(api.createComment, { ...on(script.id), body: { ...comment, body: '冒充' } })
  await viewer.call(api.replyComment, { ...on(comment.id), body: { ...answer.body, body: '冒充' } })
  expect(await list()).toMatchObject(seen)
})

it('只能改自己的；删除可以删自己的，管理员能删任何人的', async () => {
  const { admin, editor, viewer, write, list } = await prepare()
  const id = await write(viewer, '原来的')
  await viewer.call(api.editComment, say(id, '改过的'))
  for (const who of [admin, editor]) {
    await expect(who.call(api.editComment, say(id, '替你改'))).rejects.toThrow('只能改自己的评论')
  }
  await expect(editor.call(api.deleteComment, on(id))).rejects.toThrow('只能删自己的评论')
  expect(await list()).toMatchObject([{ body: '改过的' }])
  await admin.call(api.deleteComment, on(id))
  expect(await list()).toEqual([])
  await expect(viewer.call(api.editComment, say(id, '再改'))).rejects.toMatchObject({ code: 'not_found' })
})

it('管理员、编辑和作者能标记已解决，别的只读身份不行；已解决的要重新打开才能回复', async () => {
  const { admin, editor, viewer, invite, write, list } = await prepare()
  const id = await write(viewer, '改一下')
  const other = await invite('阿蓝', 'viewer')
  await expect(other.call(api.resolveComment, resolve(id, true))).rejects.toMatchObject({ code: 'forbidden' })
  for (const [who, name] of [
    [admin, '老张'],
    [editor, '小林'],
    [viewer, '阿青'],
  ] as const) {
    await who.call(api.resolveComment, resolve(id, true))
    expect((await list())[0]!.resolved).toMatchObject({ by: name })
    await expect(other.call(api.replyComment, reply(id, '晚了一步'))).rejects.toThrow('先重新打开')
    await who.call(api.resolveComment, resolve(id, false))
    expect((await list())[0]!.resolved).toBeNull()
  }
  await other.call(api.replyComment, reply(id, '赶上了'))
  const [thread] = await list()
  await expect(admin.call(api.resolveComment, resolve(thread!.replies[0]!.id, true))).rejects.toMatchObject({
    code: 'not_found',
  })
})

it('删掉的评论下面还有回复时留着位置，看不到原话；回复也删光就整条不见', async () => {
  const { admin, editor, viewer, write, list } = await prepare()
  const id = await write(viewer, '说错了')
  await editor.call(api.replyComment, reply(id, '我觉得没错'))
  await viewer.call(api.deleteComment, on(id))
  const [thread] = await list()
  expect(thread).toMatchObject({ body: null, author: { name: '阿青' }, replies: [{ body: '我觉得没错' }] })
  await admin.call(api.replyComment, reply(id, '接着说'))
  for (const { id: reply } of (await list())[0]!.replies) await admin.call(api.deleteComment, on(reply))
  expect(await list()).toEqual([])
  await expect(admin.call(api.replyComment, reply(id, '没有了'))).rejects.toMatchObject({ code: 'not_found' })
})

it('已批准的剧本能评论；回收站里的不能；彻底删除时一起删掉', async () => {
  const { admin, viewer, write, list, script, dataDir } = await prepare()
  tamper(dataDir, "UPDATE scripts SET status = 'approved'")
  const id = await write(viewer, '批准后的意见')
  await viewer.call(api.replyComment, reply(id, '补一句'))
  tamper(dataDir, "UPDATE scripts SET status = 'draft'")
  await admin.call(api.trashScript, on(script.id))
  for (const attempt of [list(), viewer.call(api.replyComment, reply(id, '还在吗')), write(viewer, '新的')]) {
    await expect(attempt).rejects.toMatchObject({ code: 'not_found' })
  }
  await admin.call(api.purge, { body: { type: 'script', id: script.id } })
  const db = new Database(join(dataDir, 'juben.db'), { readonly: true })
  expect(db.prepare('SELECT count(*) AS left FROM comments').get()).toEqual({ left: 0 })
  db.close()
})

it('每次有变化，开着这份剧本的窗口马上收到通知', async () => {
  const { admin, viewer, write, script } = await prepare()
  const peer = await open(viewer, script.id).ready()
  const told = () => peer.messages.filter(({ t }) => t === 'comments').length
  const id = await write(admin, '看这里')
  await until(() => told() === 1, '收到新评论')
  await admin.call(api.replyComment, reply(id, '再看'))
  await admin.call(api.editComment, say(id, '看这里呀'))
  await admin.call(api.resolveComment, resolve(id, true))
  await admin.call(api.deleteComment, on(id))
  await until(() => told() === 5, '收到后面四次变化')
})
