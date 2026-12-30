import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './shell.ts'
import type { Computer } from './shell.ts'

const backup = (page: Page) => page.getByRole('group', { name: '自动备份' })
/** 点齿轮，再点左下角的「设置」。 */
async function openSettings(page: Page): Promise<void> {
  await page.getByRole('link', { name: '设置' }).click()
  await page.getByRole('navigation', { name: '设置' }).getByRole('link', { name: '设置' }).click()
}
/** 这个文件夹里有几份做完的备份。 */
const countIn = (directory: string) => () => readdirSync(directory).filter((name) => name.endsWith('.json')).length
const problem = (page: Page) => page.getByRole('alert').filter({ visible: true })

async function addProject(page: Page, name: string): Promise<void> {
  await page.getByRole('link', { name: '项目' }).click()
  await page.getByRole('button', { name: '新建项目' }).first().click()
  await page.getByLabel('项目名').fill(name)
  await page.keyboard.press('Enter')
  await expect(page.getByText(name).first()).toBeVisible()
}

/** 主机那台电脑上发一条邀请，换成在这台电脑上能用的地址。 */
async function invite(page: Page): Promise<string> {
  const link = await page.evaluate(async () => {
    const headers = { 'content-type': 'application/json' }
    const body = JSON.stringify({ name: '小林', role: 'editor' })
    const response = await fetch('/api/members', { method: 'POST', headers, body })
    return ((await response.json()) as { links: string[] }).links[0]!
  })
  return `${new URL(page.url()).origin}/join#${link.split('#')[1]}`
}

test('换到 NAS 上备份；换一台电脑从备份恢复，同事填新地址就能接着用', async ({ newComputer, directory }) => {
  const [old, next, lin] = [await newComputer(), await newComputer(), await newComputer()]
  const page = await old.becomeHost()
  await addProject(page, '线上出游')
  const member = await lin.join(await invite(page))

  const nas = join(directory, 'NAS')
  const place = join(nas, 'Plume 备份')
  mkdirSync(nas)
  writeFileSync(join(nas, '合同.docx'), '')
  await openSettings(page)
  await expect(backup(page)).toContainText(join(old.dataDir, 'backups'))
  await old.pick(join(directory, 'OneDrive'))
  await page.getByRole('button', { name: '换个位置…' }).click()
  await expect(page.getByText('这个文件夹会自动同步到网上，剧本会跟着传出公司。请换一个。')).toBeVisible()
  await old.pick(nas)
  await page.getByRole('button', { name: '换个位置…' }).click()
  await expect(backup(page)).toContainText(/今天 \d\d:\d\d/)
  await expect(backup(page)).toContainText(place)
  expect(old.settings).toMatchObject({ backupTo: { [old.dataDir]: place } })

  // 意外退出后重新启动，还是备份到新的位置。
  const pid = (await old.hostPid())!
  process.kill(pid, 'SIGKILL')
  await expect.poll(async () => ((await old.hostPid()) ?? pid) !== pid).toBe(true)
  await page.getByRole('button', { name: '立即备份' }).click()
  await expect.poll(countIn(place)).toBe(2)
  await expect(backup(page)).toContainText(place)
  await old.leaveBy(() => old.quit())

  const restored = await next.start()
  await restored.getByRole('button', { name: '从备份恢复' }).click()
  await restored.getByRole('button', { name: '恢复', exact: true }).click()
  await expect(problem(restored)).toHaveText('请先选备份在哪里。')
  await next.pick(directory)
  await restored.getByRole('button', { name: '选文件夹' }).click()
  await expect(problem(restored)).toContainText('这里没有 Plume 的备份')
  await next.pick(nas)
  await restored.getByRole('button', { name: '选文件夹' }).click()
  await expect(restored.getByLabel('备份在哪里')).toHaveValue(place)
  await expect(restored.getByLabel('恢复哪一天的').locator('option')).toHaveCount(2)
  await expect(restored.getByLabel('恢复哪一天的')).toContainText(/\d日 \d\d:\d\d · 0 份剧本 · 青禾/)
  await next.pick(next.dataDir)
  await restored.getByRole('button', { name: '换个位置' }).click()
  await expect(restored.getByLabel('剧本恢复到哪里')).toHaveValue(next.dataDir)
  await restored.getByRole('button', { name: '恢复', exact: true }).click()
  await expect(restored.getByText('线上出游').first()).toBeVisible()
  await expect(restored.getByRole('button', { name: /老张/ })).toBeVisible()
  expect(await next.read('asked')).toEqual(['恢复好了，这台电脑现在是主机'])
  expect(next.settings).toMatchObject({ use: { as: 'host', dataDir: next.dataDir } })
  expect(readdirSync(next.dataDir).filter((name) => name.startsWith('.'))).toEqual([])

  await member.reload().catch(() => {})
  await member.getByLabel('主机换了地址？').fill(`127.0.0.1:${next.port}`)
  await member.getByRole('button', { name: '用这个地址' }).click()
  await expect(member.getByText('线上出游').first()).toBeVisible()
  await expect(member.getByRole('button', { name: /小林/ })).toBeVisible()
})

test('剧本数据坏了时，主机说明原因，可以恢复到旁边的文件夹，原来的不动', async ({ computer, directory }) => {
  const page = await computer.becomeHost()
  await addProject(page, '线上出游')
  await openSettings(page)
  await page.getByRole('button', { name: '立即备份' }).click()
  await expect(backup(page)).toContainText(/今天 \d\d:\d\d/)
  await addProject(page, '备份以后写的')
  await computer.leaveBy(() => computer.quit())
  const file = join(computer.dataDir, 'plume.db')
  const damaged = Buffer.alloc(200_000, 7)
  writeFileSync(file, damaged)
  // 后来换到 NAS 上备份，现在没有连上，只能用以前留在这台电脑上的。
  const nas = join(directory, 'NAS/Plume 备份')
  const backupTo = { [computer.dataDir]: nas }
  writeFileSync(join(computer.directory, 'shell/settings.json'), JSON.stringify({ ...computer.settings, backupTo }))

  // 登录电脑时在后台启动，也要让人知道。
  await computer.startHidden('--hidden')
  const again = computer.running.windows()[0] ?? (await computer.running.waitForEvent('window'))
  expect(await computer.read('asked')).toEqual(['主机停下了，其他人现在连不上'])
  await expect(again.getByRole('heading', { name: '主机没有启动成功' })).toBeVisible()
  await expect(again.locator('#failed-reason')).toContainText('剧本数据损坏了，打不开')
  await expect(again.getByRole('button', { name: '再试一次' })).toBeHidden()
  await again.getByRole('button', { name: '从备份恢复' }).click()
  await again.getByRole('button', { name: '返回' }).click()
  await expect(again.getByRole('heading', { name: '主机没有启动成功' })).toBeVisible()
  await again.getByRole('button', { name: '从备份恢复' }).click()
  await expect(again.getByLabel('备份在哪里')).toHaveValue(join(computer.dataDir, 'backups'))
  await expect(again.getByLabel('剧本恢复到哪里')).toHaveValue(`${computer.dataDir} 2`)
  await again.getByRole('button', { name: '恢复', exact: true }).click()
  await expect(again.getByText('线上出游').first()).toBeVisible()
  await expect(again.getByText('备份以后写的')).toBeHidden()
  await expect.poll(async () => (await computer.read('asked')).at(-1)).toBe('恢复好了')
  expect(readFileSync(file).equals(damaged)).toBe(true)
  expect(existsSync(join(`${computer.dataDir} 2`, 'plume.db'))).toBe(true)
  // 主机还是这一台，恢复以后也备份到原来选过的地方。
  const next = `${computer.dataDir} 2`
  expect(computer.settings).toMatchObject({ use: { dataDir: next }, backupTo: { ...backupTo, [next]: nas } })
})

test('从移动硬盘恢复的，问过才接着往那里备份：只是试一试的，不能和真正的主机混在一起', async ({
  computer,
  newComputer,
  directory,
  later,
}) => {
  test.skip(process.platform !== 'darwin', '用磁盘映像当移动硬盘')
  const page = await computer.becomeHost()
  await openSettings(page)
  await page.getByRole('button', { name: '立即备份' }).click()
  await expect(backup(page)).toContainText(/今天 \d\d:\d\d/)
  await computer.leaveBy(() => computer.quit())

  const disk = join(directory, '移动硬盘')
  mkdirSync(disk)
  const hdiutil = (...args: string[]) => execFileSync('hdiutil', args, { stdio: 'ignore' })
  hdiutil('create', '-size', '20m', '-fs', 'HFS+', '-volname', 'Plume 测试', join(directory, '硬盘.dmg'))
  hdiutil('attach', '-nobrowse', '-noautoopen', '-mountpoint', disk, join(directory, '硬盘.dmg'))
  later(() => hdiutil('detach', '-force', disk))
  cpSync(join(computer.dataDir, 'backups'), join(disk, 'backups'), { recursive: true })

  /** 从移动硬盘恢复，弹出来的话选第几个按钮。返回「主机」页。 */
  const restoreOn = async (next: Computer, choice: number) => {
    const restored = await next.start()
    await next.answer(choice)
    await restored.getByRole('button', { name: '从备份恢复' }).click()
    await next.pick(disk)
    await restored.getByRole('button', { name: '选文件夹' }).click()
    await expect(restored.getByLabel('备份在哪里')).toHaveValue(join(disk, 'backups'))
    await next.pick(next.dataDir)
    await restored.getByRole('button', { name: '换个位置' }).click()
    await expect(restored.getByLabel('剧本恢复到哪里')).toHaveValue(next.dataDir)
    await restored.getByRole('button', { name: '恢复', exact: true }).click()
    await openSettings(restored)
    return restored
  }

  const [trial, next] = [await newComputer(), await newComputer()]
  const tried = await restoreOn(trial, 1)
  await expect(backup(tried)).toContainText(join(trial.dataDir, 'backups'))
  await tried.getByRole('button', { name: '立即备份' }).click()
  await expect(backup(tried)).toContainText(/今天 \d\d:\d\d/)
  await expect(backup(tried)).toContainText('备份和剧本在同一块硬盘上')
  expect(countIn(join(disk, 'backups'))()).toBe(1)

  const restored = await restoreOn(next, 0)
  await expect(backup(restored)).toContainText(join(disk, 'backups'))
  await expect.poll(countIn(join(disk, 'backups'))).toBe(2)
  await expect(backup(restored)).not.toContainText('同一块硬盘')
  expect(next.settings).toMatchObject({ backupTo: { [next.dataDir]: join(disk, 'backups') } })
})
