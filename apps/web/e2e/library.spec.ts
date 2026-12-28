import { writeFile } from 'node:fs/promises'
import { expect, test } from './host.ts'
import { fixture, small } from './samples.ts'

test('项目和剧本：新建、改名、复制、移动、删除、恢复、彻底删除', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/')
  for (const name of ['出游', '回家']) {
    await page.getByRole('button', { name: '新建项目' }).click()
    await page.getByLabel('项目名').fill(name)
    await page.getByRole('button', { name: '新建', exact: true }).click()
    await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible()
  }
  await page.getByLabel('搜索项目').fill('回')
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await page.getByLabel('搜索项目').fill('')

  await page.getByRole('link', { name: /出游/ }).click()
  await expect(page).toHaveURL(/\/projects\//)
  const project = page.url()
  await page.getByRole('button', { name: '新建剧本' }).click()
  await page.getByLabel('剧本名').fill('第一集')
  await page.getByRole('button', { name: '新建', exact: true }).click()
  // 建好后直接离开列表去写，这里回到列表接着测。
  await expect(page).not.toHaveURL(project)
  await page.goto(project)

  const menu = async (script: string, item: string) => {
    await page.getByRole('button', { name: `${script} 的更多操作` }).click()
    await page.getByRole('menuitem', { name: item }).click()
  }
  await menu('第一集', '改名')
  await page.getByRole('textbox', { name: '剧本名' }).fill('第一集 出发')
  await page.getByRole('button', { name: '保存' }).click()
  await menu('第一集 出发', '复制')
  await expect(page.getByRole('link', { name: /第一集 出发 副本/ })).toBeVisible()
  await menu('第一集 出发 副本', '移到别的项目')
  await page.getByRole('menuitem', { name: '回家' }).click()
  await expect(page.getByRole('link', { name: /副本/ })).toBeHidden()

  await menu('第一集 出发', '删除')
  await expect(page.getByText('还没有剧本')).toBeVisible()
  await page.getByRole('button', { name: '撤销' }).click()
  await expect(page.getByRole('link', { name: /第一集 出发/ })).toBeVisible()

  await menu('第一集 出发', '删除')
  await page.getByRole('link', { name: '回收站' }).click()
  await page.getByRole('button', { name: '彻底删除' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '彻底删除' }).click()
  await expect(page.getByText('回收站是空的')).toBeVisible()
})

test('导入：先预览，确认后得到一份新剧本', async ({ host }) => {
  const { page } = await host.owner()
  await host.script(small('甲'))
  await page.goto('/')
  await page.getByRole('link', { name: /线上出游远行/ }).click()
  await expect(page).toHaveURL(/\/projects\//)
  const project = page.url()
  await page.getByRole('button', { name: '导入' }).click()
  await page.getByLabel('剧本文字').fill(await fixture(2))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('6 格 · 33 镜 · 共 90.0 秒')).toBeVisible()
  await expect(dialog.getByText('15.0 / 15.0 秒')).toHaveCount(6)
  await expect(page.getByLabel('剧本名')).toHaveValue('样本2 · 六格剧本')
  await dialog.getByRole('button', { name: '导入' }).click()
  await expect(page).not.toHaveURL(project)
  await page.goto(project)
  await expect(page.getByRole('link', { name: /样本2/ })).toContainText('6 格 · 33 镜 · 90.0 秒')
})

test('导入文件：旧记事本的 GBK 文件也能认，没有镜头时说明白', async ({ host }, info) => {
  const { page } = await host.owner()
  await host.script(small('甲'))
  // 「出门」两个字的 GBK 编码。
  const file = info.outputPath('第二集.txt')
  await writeFile(file, Buffer.from([0xb3, 0xf6, 0xc3, 0xc5]))
  await page.goto('/')
  await page.getByRole('link', { name: /线上出游远行/ }).click()
  await page.getByRole('button', { name: '导入' }).click()
  await page.getByLabel('选文件').setInputFiles(file)
  await expect(page.getByLabel('剧本文字')).toHaveValue('出门')
  await expect(page.getByText('没有识别到镜头')).toBeVisible()
  await expect(page.getByLabel('剧本名')).toHaveValue('第二集')
})
