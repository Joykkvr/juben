import { api, MAX_WORKS } from '@juben/contract'
import type { WorkInput } from '@juben/contract'
import { newId } from '@juben/script'
import { expect, it } from 'vitest'
import { startHost, startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'

const film = (title: string, change: Partial<WorkInput> = {}): WorkInput => ({
  title,
  place: `飞书云盘/${title}.mp4`,
  posts: [],
  note: '',
  ...change,
})
const on = (id: string) => ({ params: { id } })
const post = (platform: string, date = '') => ({ platform, url: '', date })

async function prepare() {
  const team = await startTeam()
  const { owner } = team
  const lin = await team.invite('小林', 'editor')
  const approve = async (id: string) => {
    await owner.call(api.submitScript, on(id))
    await owner.call(api.approveScript, on(id))
  }
  const approved = async (title: string) => {
    const { id } = await team.write(title)
    await approve(id)
    return id
  }
  const list = (who: Computer = owner) => who.call(api.works)
  /** 等着做的，和做好的，各有哪几部。 */
  const titles = async () => {
    const { waiting, works } = await list()
    return [waiting.map(({ title }) => title), works.map(({ title }) => title)]
  }
  const add = async (who: Computer, work: WorkInput, scriptId: string | null = null, id = newId()) => {
    await who.call(api.addWorks, { body: { works: [{ ...work, id, scriptId }] } })
    return id
  }
  return { ...team, lin, approve, approved, list, titles, add }
}

it('批准了的剧本自动等着做，新批准的在前；退回草稿就不见，再批准又出现', async () => {
  const { owner, approve, approved, write, list, titles } = await prepare()
  const first = await approved('第一集')
  await approved('第二集')
  await write('没批准的')
  expect((await list()).waiting).toEqual([
    expect.objectContaining({ title: '第二集' }),
    { scriptId: first, title: '第一集', project: '线上出游', approvedAt: expect.any(String) as string },
  ])
  await owner.call(api.reopenScript, on(first))
  expect(await titles()).toEqual([['第二集'], []])
  await approve(first)
  expect(await titles()).toEqual([['第一集', '第二集'], []])
})

it('填上成片就不再等着；剧本退回草稿、删掉、彻底删除以后，做好的片子都还在', async () => {
  const { owner, lin, project, approved, list, titles, add } = await prepare()
  const script = await approved('好运')
  const posts = [{ platform: '抖音', url: 'https://v.douyin.com/a/', date: '2026-12-30' }]
  const id = await add(lin, film('好运到了', { posts, note: '横版' }), script)
  const saved = {
    id,
    ...film('好运到了', { posts, note: '横版' }),
    script: { id: script, project: '线上出游' },
    updatedAt: expect.any(String) as string,
    updatedBy: '小林',
  }
  expect(await list()).toEqual({ waiting: [], works: [saved] })

  await owner.call(api.reopenScript, on(script))
  expect(await list()).toEqual({ waiting: [], works: [saved] })
  // 剧本打不开了，就不给链接。
  await owner.call(api.trashScript, on(script))
  expect((await list()).works).toEqual([{ ...saved, script: null }])
  await owner.call(api.purge, { body: { type: 'script', id: script } })
  expect((await list()).works).toEqual([{ ...saved, script: null }])

  const other = await approved('回家')
  await add(lin, film('回家'), other)
  await owner.call(api.reopenScript, on(other))
  await owner.call(api.trashProject, on(project.id))
  expect((await list()).works).toMatchObject([{ title: '回家', script: null }, { title: '好运到了' }])
  await owner.call(api.purge, { body: { type: 'project', id: project.id } })
  expect(await titles()).toEqual([[], ['回家', '好运到了']])
})

it('只读的人能看，不能加、改、删；没加入的什么都看不到', async () => {
  const { computer, invite, lin, list, add } = await prepare()
  const id = await add(lin, film('好运'))
  const viewer = await invite('阿青', 'viewer')
  const { works } = await list(viewer)
  expect(works).toMatchObject([{ title: '好运' }])
  const body = { ...film('改了'), updatedAt: works[0]!.updatedAt, editId: newId() }
  for (const attempt of [
    add(viewer, film('我的')),
    viewer.call(api.updateWork, { ...on(id), body }),
    viewer.call(api.trashWork, on(id)),
  ]) {
    await expect(attempt).rejects.toMatchObject({ code: 'forbidden' })
  }
  await expect(list(computer())).rejects.toMatchObject({ code: 'unauthorized' })
})

it('两个人填同一份剧本，后来的不存，说得出是谁填过了、在清单里叫什么', async () => {
  const { owner, lin, approved, titles, add } = await prepare()
  const [script, other] = [await approved('好运'), await approved('回家')]
  await add(lin, film('好运'), script)
  await add(lin, film('回家过年'), other)
  for (const [scriptId, message] of [
    [script, '刚才小林已经填过「好运」了，所以没有保存。清单里能看到填的是什么'],
    [other, '刚才小林已经填过「回家」了，所以没有保存。清单里叫「回家过年」'],
  ] as const) {
    await expect(add(owner, film('老张填的'), scriptId)).rejects.toMatchObject({ code: 'conflict', message })
  }
  expect(await titles()).toEqual([[], ['回家过年', '好运']])
})

it('删掉以后剧本又等着做，能再填；再恢复原来那部，两部都在', async () => {
  const { owner, lin, approved, titles, add } = await prepare()
  const script = await approved('好运')
  const id = await add(lin, film('小林填的'), script)
  await owner.call(api.trashWork, on(id))
  expect(await titles()).toEqual([['好运'], []])
  await add(owner, film('老张填的'), script)
  expect(await titles()).toEqual([[], ['老张填的']])
  await owner.call(api.restore, { body: { type: 'work', id } })
  expect(await titles()).toEqual([[], ['老张填的', '小林填的']])
})

it('正在填的时候剧本没了，片子照样记下来；剧本从回收站里回来，又连得上', async () => {
  const { owner, lin, approve, write, approved, list, add } = await prepare()
  const [trashed, purged] = [await approved('好运'), await approved('回家')]
  for (const id of [trashed, purged]) {
    await owner.call(api.reopenScript, on(id))
    await owner.call(api.trashScript, on(id))
  }
  await owner.call(api.purge, { body: { type: 'script', id: purged } })
  await add(lin, film('好运'), trashed)
  await add(lin, film('回家'), purged)
  expect((await list()).works).toMatchObject([
    { title: '回家', script: null },
    { title: '好运', script: null },
  ])
  await owner.call(api.restore, { body: { type: 'script', id: trashed } })
  await approve(trashed)
  expect(await list()).toMatchObject({
    waiting: [],
    works: [
      { title: '回家', script: null },
      { title: '好运', script: { id: trashed } },
    ],
  })
  await write('用不到的')
})

it('没等到回话，再发一次不会多出一部，内容用后来的', async () => {
  const { owner, lin, approved, list, titles, add } = await prepare()
  const script = await approved('好运')
  const id = await add(lin, film('好运'), script)
  await add(lin, film('好运到了', { note: '又补了一句' }), script, id)
  expect(await titles()).toEqual([[], ['好运到了']])
  const [seen] = (await list()).works
  expect(seen).toMatchObject({ id, note: '又补了一句' })

  // 其实存好了，别人接着填了平台：再发一次不能盖掉。
  const more = film('好运到了', { posts: [post('抖音')] })
  await owner.call(api.updateWork, { ...on(id), body: { ...more, updatedAt: seen!.updatedAt, editId: newId() } })
  await add(lin, film('好运到了', { note: '又补了一句' }), script, id)
  expect((await list()).works).toMatchObject([{ ...more, updatedBy: '老张' }])

  // 别人删掉了的，说清楚去哪里找。
  await owner.call(api.trashWork, on(id))
  await expect(add(lin, film('好运到了'), script, id)).rejects.toMatchObject({
    code: 'conflict',
    message: '「好运到了」刚才已经加好了，后来被老张删掉了。在回收站里能恢复',
  })
  expect(await titles()).toEqual([['好运'], []])
})

it('改同一条，后来的不存，说得出是谁改过；只有同一个窗口接着存才不拦', async () => {
  const { owner, lin, list, add } = await prepare()
  const id = await add(owner, film('好运'))
  const [seen] = (await list()).works
  /** 打开一个窗口，返回「保存」。都是照着最开始看到的改的。 */
  const open = (who: Computer) => {
    const editId = newId()
    return (change: Partial<WorkInput>) =>
      who.call(api.updateWork, { ...on(id), body: { ...film('好运', change), updatedAt: seen!.updatedAt, editId } })
  }
  const [save, others, another] = [open(lin), open(owner), open(lin)]
  await save({ posts: [post('抖音')] })
  // 自己开的另一个窗口也拦：几个人可能共用一个名字。
  for (const late of [others, another]) {
    await expect(late({ note: '横版' })).rejects.toMatchObject({
      code: 'conflict',
      message: '刚才小林改过这一条，所以没有保存。看一眼现在的，再保存一次',
    })
  }
  expect((await list()).works).toMatchObject([{ posts: [post('抖音')], note: '', updatedBy: '小林' }])
  await save({ posts: [post('抖音')], note: '竖版' })
  expect((await list()).works).toMatchObject([{ posts: [post('抖音')], note: '竖版' }])
})

it('删掉的进回收站，能恢复，只有管理员能彻底删除', async () => {
  const { owner, lin, list, titles, add } = await prepare()
  const id = await add(lin, film('好运'))
  const [seen] = (await list()).works
  await lin.call(api.trashWork, on(id))
  expect(await titles()).toEqual([[], []])
  expect(await lin.call(api.trash)).toEqual([
    { type: 'work', id, name: '好运', from: null, deletedAt: expect.any(String) as string },
  ])
  await expect(lin.call(api.trashWork, on(id))).rejects.toThrow('成品不存在，可能已经被删除')
  const save = () =>
    lin.call(api.updateWork, { ...on(id), body: { ...film('好运'), updatedAt: seen!.updatedAt, editId: newId() } })
  await expect(save()).rejects.toMatchObject({
    code: 'conflict',
    message: '刚才小林把这一条删掉了，所以没有保存。先从回收站里恢复，才能改',
  })

  const target = { body: { type: 'work' as const, id } }
  await lin.call(api.restore, target)
  expect(await titles()).toEqual([[], ['好运']])
  await save()
  await expect(owner.call(api.purge, target)).rejects.toMatchObject({ code: 'not_found' })

  await lin.call(api.trashWork, on(id))
  await expect(lin.call(api.purge, target)).rejects.toMatchObject({ code: 'forbidden' })
  await owner.call(api.purge, target)
  expect(await owner.call(api.trash)).toEqual([])
  for (const attempt of [owner.call(api.restore, target), save()]) {
    await expect(attempt).rejects.toThrow('成品不存在')
  }
})

it('新的在前：发布过的看最近一次发布的日期，没有日期的看哪天填的；一次加的照原来的顺序', async () => {
  const { lin, titles } = await prepare()
  const works = [
    film('早发的', { posts: [post('抖音', '2020-03-01')] }),
    film('又发了一次', { posts: [post('抖音', '2020-01-01'), post('小红书', '2020-05-01'), post('视频号')] }),
    film('没写日期', { posts: [post('抖音')] }),
    film('没发'),
  ].map((work) => ({ ...work, id: newId(), scriptId: null }))
  await lin.call(api.addWorks, { body: { works } })
  expect(await titles()).toEqual([[], ['没写日期', '没发', '又发了一次', '早发的']])
})

it('一次加很多部：再发一次不会多，有一部不行就都不加', async () => {
  const { owner, lin, approved, titles, add } = await prepare()
  const many = Array.from({ length: MAX_WORKS }, (_, i) => ({ ...film(`第${i}部`), id: newId(), scriptId: null }))
  for (let i = 0; i < 2; i++) await lin.call(api.addWorks, { body: { works: many } })
  expect((await titles())[1]).toEqual(many.map(({ title }) => title))
  const tooMany = [...many, { ...film('多一部'), id: newId(), scriptId: null }]
  await expect(lin.call(api.addWorks, { body: { works: tooMany } })).rejects.toThrow('一次最多加 500 部，请分几次加')

  const script = await approved('好运')
  await add(owner, film('老张填的'), script)
  const works = [
    { ...film('前面的'), id: newId(), scriptId: null },
    { ...film('撞上的'), id: newId(), scriptId: script },
  ]
  await expect(lin.call(api.addWorks, { body: { works } })).rejects.toMatchObject({
    code: 'conflict',
    message: '刚才老张已经填过「好运」了，所以这一次都没有加。清单里叫「老张填的」',
  })
  const [, made] = await titles()
  expect(made).toHaveLength(MAX_WORKS + 1)
  expect(made).not.toContain('前面的')
})

it('从没有成品清单的旧版升级上来，以前批准的也都等着做', async () => {
  const { dataDir, approved, close } = await prepare()
  await approved('好运')
  await close()
  for (const table of ['ai_uses', 'providers', 'works']) tamper(dataDir, `DROP TABLE ${table}`)
  tamper(dataDir, "DELETE FROM _migrations WHERE name >= '0006'")
  const { owner, enter } = await startHost(dataDir)
  await enter()
  expect(await owner.call(api.works)).toMatchObject({ waiting: [{ title: '好运' }], works: [] })
})
