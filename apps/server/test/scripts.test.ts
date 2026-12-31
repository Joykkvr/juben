import { readdirSync, readFileSync } from 'node:fs'
import { api, paths } from '@juben/contract'
import { exportMarkdown, importMarkdown, readScriptDoc } from '@juben/script'
import type { JSONContent } from '@juben/script'
import ExcelJS from 'exceljs'
import { expect, it } from 'vitest'
import { onDisk, startTeam, tamper } from './harness.ts'

const FIXTURES = new URL('../../../packages/script/test/fixtures/', import.meta.url)
const stories = readdirSync(FIXTURES).filter((name) => name.endsWith('.md'))

const stored = (dataDir: string, scriptId: string) =>
  readScriptDoc(onDisk(dataDir, scriptId).doc).toJSON() as JSONContent

it('导入三份六格剧本：格数、镜数、总时长都对，存下来的内容和原文一致', async () => {
  const { write, dataDir } = await startTeam()
  const counts = []
  for (const name of stories) {
    const source = readFileSync(new URL(name, FIXTURES), 'utf8')
    const script = await write(name, source)
    counts.push([script.segmentCount, script.shotCount, script.totalTenths])
    const { title, defaultTarget } = importMarkdown(source)
    const doc = stored(dataDir, script.id)
    expect(exportMarkdown({ title: title!, defaultTarget, doc })).toBe(source.replace(/\n{3,}/g, '\n\n'))
  }
  expect(counts.sort()).toEqual([
    [6, 31, 900],
    [6, 33, 900],
    [6, 34, 900],
  ])
})

it('新剧本默认每格 15 秒，内容是一个空段落', async () => {
  const { write, dataDir } = await startTeam()
  const script = await write('空白')
  expect(script).toMatchObject({ defaultTarget: 15, segmentCount: 0, status: 'draft', updatedBy: '老张' })
  expect(stored(dataDir, script.id)).toMatchObject({ content: [{ type: 'paragraph' }] })
})

it('改名、改目标时长、移到别的项目', async () => {
  const { owner, invite, write, project } = await startTeam()
  const script = await write('旧名')
  const other = await owner.call(api.createProject, { body: { name: '另一个项目' } })
  const editor = await invite('小林', 'editor')
  const body = { title: '新名', defaultTarget: 12, projectId: other.id }
  await editor.call(api.updateScript, { params: { id: script.id }, body })
  expect(await owner.call(api.scripts, { params: { id: project.id } })).toEqual([])
  expect(await owner.call(api.scripts, { params: { id: other.id } })).toMatchObject([
    { title: '新名', defaultTarget: 12, updatedBy: '小林' },
  ])
})

it('复制出来的内容一样，所有编号都换新', async () => {
  const { owner, write, dataDir } = await startTeam()
  const source = await write('原本', '## A · 室内\n\n**1（2.0s · 特写）** 门开了。')
  const copy = await owner.call(api.copyScript, { params: { id: source.id } })
  expect(copy).toMatchObject({ title: '原本 副本', segmentCount: 1, shotCount: 1, totalTenths: 20 })
  const [before, after] = [source, copy].map(({ id }) => stored(dataDir, id).content!)
  expect(after!.map(({ attrs }) => attrs!.size)).toEqual([undefined, '特写'])
  expect(new Set([...before!, ...after!].map(({ attrs }) => attrs!.id)).size).toBe(4)
})

it('删除进回收站，编辑能恢复，只有管理员能彻底删除', async () => {
  const { owner, invite, write, project } = await startTeam()
  const editor = await invite('小林', 'editor')
  const script = await write('要删的')
  await editor.call(api.trashScript, { params: { id: script.id } })
  await expect(editor.call(api.script, { params: { id: script.id } })).rejects.toMatchObject({ code: 'not_found' })
  expect(await editor.call(api.trash)).toMatchObject([{ type: 'script', name: '要删的', from: project.name }])

  const target = { body: { type: 'script' as const, id: script.id } }
  await editor.call(api.restore, target)
  expect(await editor.call(api.scripts, { params: { id: project.id } })).toHaveLength(1)
  await expect(owner.call(api.purge, target)).rejects.toMatchObject({ code: 'not_found' })

  await editor.call(api.trashScript, { params: { id: script.id } })
  await expect(editor.call(api.purge, target)).rejects.toMatchObject({ code: 'forbidden' })
  await owner.call(api.purge, target)
  expect(await owner.call(api.trash)).toEqual([])
})

it('删除项目时里面的剧本一起进回收站，恢复时一起回来', async () => {
  const { owner, write, project } = await startTeam()
  const script = await write('一起走')
  await owner.call(api.trashProject, { params: { id: project.id } })
  await expect(owner.call(api.script, { params: { id: script.id } })).rejects.toMatchObject({ code: 'not_found' })
  expect(await owner.call(api.trash)).toMatchObject([{ type: 'project', name: '线上出游' }])
  await owner.call(api.restore, { body: { type: 'project', id: project.id } })
  expect(await owner.call(api.script, { params: { id: script.id } })).toMatchObject({ title: '一起走' })
})

it('内容坏了的打不开，也就没法先退回草稿，已批准的也能直接删', async () => {
  const { owner, write, dataDir } = await startTeam()
  const { id } = await write('定稿')
  const trash = () => owner.call(api.trashScript, { params: { id } })
  tamper(dataDir, "UPDATE scripts SET status = 'approved'")
  await expect(trash()).rejects.toThrow('已批准的剧本要先退回草稿才能删除')
  tamper(dataDir, "UPDATE script_docs SET state = x'0000'")
  await trash()
  expect(await owner.call(api.trash)).toMatchObject([{ id }])
})

it('已批准的剧本不能改名、不能删，所在的项目也不能删', async () => {
  const { owner, write, project, dataDir } = await startTeam()
  const script = await write('定稿')
  tamper(dataDir, "UPDATE scripts SET status = 'approved' WHERE id = ?", script.id)
  const params = { id: script.id }
  for (const attempt of [
    owner.call(api.updateScript, { params, body: { title: '改' } }),
    owner.call(api.trashScript, { params }),
    owner.call(api.trashProject, { params: { id: project.id } }),
  ]) {
    await expect(attempt).rejects.toMatchObject({ code: 'conflict' })
  }
})

it('只读身份能看能导出，不能新建和删除', async () => {
  const { invite, write, project } = await startTeam()
  const script = await write('给人看的')
  const viewer = await invite('阿青', 'viewer')
  expect(await viewer.call(api.script, { params: { id: script.id } })).toMatchObject({ title: '给人看的' })
  expect((await viewer.fetch(paths.excel(script.id))).status).toBe(200)
  await expect(viewer.call(api.createScript, { body: { projectId: project.id, title: '我的' } })).rejects.toMatchObject(
    { code: 'forbidden' },
  )
  await expect(viewer.call(api.trashScript, { params: { id: script.id } })).rejects.toMatchObject({ code: 'forbidden' })
})

const sheetsOf = async (response: Response) => {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await response.arrayBuffer())
  return workbook.worksheets
}

it('Excel 一镜一行，每格一行标题带合计', async () => {
  const { owner, write } = await startTeam()
  const script = await write(
    '出门/回家',
    '每格 5s\n\n## A · 出门\n\n**1（2.0s · 特写）** 门开了。\n\n镜头：推近\n\n镜头：停住\n\n镜头角度：俯拍\n\n光影：暖光\n\n备注：补拍\n\n**2（未定）** 他走出来。',
  )
  const response = await owner.fetch(paths.excel(script.id))
  expect(response.headers.get('content-disposition')).toContain(encodeURIComponent('出门/回家.xlsx'))
  const [sheet, ...rest] = await sheetsOf(response)
  const columns = Array.from({ length: 10 }, (_, i) => i + 1)
  const rows = [1, 2, 3, 4].map((row) => columns.map((column) => sheet!.getCell(row, column).value ?? ''))
  expect(sheet!.name).toBe('出门 回家')
  // 没有发布文案，就只有分镜表。
  expect(rest).toEqual([])
  expect(rows).toEqual([
    ['镜号', '景别', '时长（秒）', '画面', '镜头', '镜头角度', '光影/滤镜/风格', '音效', '对白', '备注'],
    Array(10).fill('A · 出门    合计 2.0 / 5.0 秒，1 镜没填时长'),
    [1, '特写', 2, '门开了。', '推近\n停住', '俯拍', '暖光', '', '', '补拍'],
    [2, '', '', '他走出来。', '', '', '', '', '', ''],
  ])
  // 每一列都设过宽度，画面最宽。没设过的，Excel 里只有 8 个字宽。
  const widths = columns.map((column) => sheet!.getColumn(column).width ?? 0)
  expect(Math.min(...widths.slice(3))).toBeGreaterThan(12)
  expect(Math.max(...widths)).toBe(widths[3])
})

it('有发布文案时，Excel 多一张表，一段一行；剧本名和它重名、是 Excel 不让用的名字，也能导出', async () => {
  const { owner, write } = await startTeam()
  const markdown = (post: string) => `小故事。\n\n### 发布文案\n\n${post}\n\n## A · 出门\n\n**1（2.0s）** 门开了。`
  const post = '好运到了\n\n=明年请多关照。\n\n#清河小馆 #小兔子'
  for (const [title, name] of [
    ['拆快递', '拆快递'],
    ['发布文案', '分镜表'],
    ['History', '分镜表'],
  ]) {
    const script = await write(title!, markdown(post))
    const [board, words, ...rest] = await sheetsOf(await owner.fetch(paths.excel(script.id)))
    expect([board!.name, words!.name, rest.length]).toEqual([name, '发布文案', 0])
    expect(board!.getCell(3, 4).value).toBe('门开了。')
    expect(words!.getColumn(1).values.slice(1)).toEqual(['好运到了', '=明年请多关照。', '#清河小馆 #小兔子'])
    expect(words!.getCell(1, 1).alignment.wrapText).toBe(true)
  }
  // 只有标题、下面还没写的，不算有。
  const empty = await write('还没写', markdown(''))
  expect(await sheetsOf(await owner.fetch(paths.excel(empty.id)))).toHaveLength(1)
})
