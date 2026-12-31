import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { startGithub } from '../../server/test/fake-github.ts'
import { expect, test } from './shell.ts'

test('第一次打开选「当主机」；关了窗口还在运行，再打开直接进去', async ({ computer }) => {
  const page = await computer.becomeHost()
  expect(computer.settings).toMatchObject({ use: { as: 'host', dataDir: computer.dataDir } })
  expect(await page.evaluate(() => (window as unknown as { plume: object }).plume)).toMatchObject({
    target: `${process.platform}-${process.arch}`,
    shell: expect.stringMatching(/^[0-9a-f]{12}$/),
    isHost: true,
  })

  await computer.closeWindow()
  await expect.poll(() => computer.read('asked')).toEqual(['Plume 还在后台运行'])
  expect((await fetch(`http://127.0.0.1:${computer.port}/health`)).ok).toBe(true)

  // 又双击了一次图标：不会开第二个，而是把窗口拿出来。
  const [again] = await Promise.all([computer.running.waitForEvent('window'), computer.startAgain()])
  await expect(again.getByRole('heading', { name: '项目' })).toBeVisible()
  await computer.closeWindow()
  await expect.poll(() => computer.running.windows().length).toBe(0)
  expect(await computer.read('asked')).toHaveLength(1)
})

test('数据位置有问题时说明原因，不会开始', async ({ computer, directory }) => {
  const page = await computer.start()
  await page.getByRole('button', { name: '当主机' }).click()
  mkdirSync(join(directory, 'OneDrive'))
  await computer.pick(join(directory, 'OneDrive'))
  const before = await page.getByLabel('剧本存在哪里').inputValue()
  // 默认的位置也要在临时文件夹里，不然测试会找到这台电脑上真的剧本和备份。
  expect(before).toBe(join(computer.directory, 'shell/plume'))
  await page.getByRole('button', { name: '换个位置' }).click()
  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('自动同步')
  await expect(page.getByLabel('剧本存在哪里')).toHaveValue(before)
  await page.getByRole('button', { name: '返回' }).click()
  await expect(page.getByText('这台电脑怎么用？')).toBeVisible()
})

test('退出前先问；确定后存好再退，下次打开内容还在，不用重新登录', async ({ computer }) => {
  const page = await computer.becomeHost()
  await page.getByRole('button', { name: '新建项目' }).first().click()
  await page.getByLabel('项目名').fill('线上出游')
  await page.keyboard.press('Enter')
  await expect(page.getByText('线上出游').first()).toBeVisible()

  await computer.answer(1)
  await computer.quit()
  await expect.poll(() => computer.read('asked')).toEqual(['退出后，其他人会断开'])
  expect(await computer.hostPid()).toBeTruthy()

  await computer.answer(0)
  await computer.leaveBy(() => computer.quit())
  await expect(fetch(`http://127.0.0.1:${computer.port}/health`)).rejects.toThrow()
  // 「还在后台运行」只说一次，要留到真的只关窗口时再说。
  expect(computer.settings.knowsBackground).toBeUndefined()

  const reopened = await computer.start()
  await expect(reopened.getByText('线上出游').first()).toBeVisible()
})

test('主机意外退出会自动重新启动；反复出错就停下来说明，还能再启动', async ({ computer }) => {
  const page = await computer.becomeHost()
  const kill = async () => process.kill((await computer.hostPid())!, 'SIGKILL')
  const restarted = async (old: number | undefined) =>
    expect.poll(async () => ((await computer.hostPid()) ?? old) !== old, { timeout: 10_000 }).toBe(true)
  const isUp = () =>
    fetch(`http://127.0.0.1:${computer.port}/health`).then(
      () => true,
      () => false,
    )
  for (let time = 1; time <= 3; time++) {
    const old = await computer.hostPid()
    await kill()
    await restarted(old)
    await expect.poll(isUp).toBe(true)
  }
  // 窗口没有重新加载，页面自己接着用。
  await page.getByRole('link', { name: '团队' }).click()
  await expect(page.getByText('老张').first()).toBeVisible()
  expect(await computer.read('asked')).toEqual([])

  // 第四次不再自动启动，弹出来问。这里回答「重新启动」。
  await kill()
  await expect.poll(() => computer.read('asked')).toEqual(['主机停下了，其他人现在连不上'])
  await expect.poll(isUp).toBe(true)
})

test('主机启动不了时显示原因，解决以后点「再试一次」', async ({ computer, newComputer }) => {
  await computer.becomeHost()
  const other = await newComputer()
  // 另一个程序占着同一个端口。
  Object.assign(other, { port: computer.port })
  const page = await other.start()
  await page.evaluate(
    (directory) =>
      (window as unknown as { local: { becomeHost(path: string): Promise<void> } }).local.becomeHost(directory),
    computer.dataDir,
  )
  await expect(page.getByText('主机没有启动成功')).toBeVisible()
  await expect(page.locator('#failed-reason')).toContainText('正在被另一个主机程序使用')
  await expect(page.getByRole('button', { name: '从备份恢复' })).toBeHidden()

  await computer.leaveBy(() => computer.quit())
  await page.getByRole('button', { name: '再试一次' }).click()
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
})

test('重新选择用途：先问，主机停下，数据还在，再选同一个位置接着用', async ({ computer }) => {
  const page = await computer.becomeHost()
  await page.getByRole('button', { name: '老张，外观设置' }).click()
  await page.getByRole('menuitem', { name: '重新选择这台电脑的用途…' }).click()
  await expect(page.getByText('这台电脑怎么用？')).toBeVisible()
  expect(await computer.read('asked')).toEqual(['重新选择这台电脑的用途？'])
  await expect(fetch(`http://127.0.0.1:${computer.port}/health`)).rejects.toThrow()

  await page.getByRole('button', { name: '当主机' }).click()
  await computer.pick(computer.dataDir)
  await page.getByRole('button', { name: '换个位置' }).click()
  await expect(page.getByText('这里已经有剧本，会接着用。')).toBeVisible()
  await page.getByRole('button', { name: '开始' }).click()
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
})

test('安装程序用 --quit 让它存好退出，等它退完才返回；没开着时马上返回', async ({ computer }) => {
  expect(await computer.startAgain('--quit')).toBe(0)
  await computer.becomeHost()
  const exited = computer.exited
  expect(await computer.startAgain('--quit')).toBe(0)
  await exited
  await expect(fetch(`http://127.0.0.1:${computer.port}/health`)).rejects.toThrow()
})

test('登录电脑时在后台打开，不弹出窗口；从托盘打开', async ({ computer }) => {
  await computer.becomeHost()
  await computer.leaveBy(() => computer.quit())

  await computer.startHidden('--hidden')
  await expect.poll(() => computer.hostPid()).toBeTruthy()
  await expect
    .poll(() =>
      fetch(`http://127.0.0.1:${computer.port}/health`).then(
        ({ ok }) => ok,
        () => false,
      ),
    )
    .toBe(true)
  expect(computer.running.windows()).toEqual([])
  const [page] = await Promise.all([
    computer.running.waitForEvent('window'),
    computer.running.evaluate(({ app }) => app.emit('activate')),
  ])
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
})

test('开机启动要用户自己在设置里打开，重新打开还记得，换用途就关掉；以前没问过就登记的去掉', async ({ computer }) => {
  const page = await computer.becomeHost()
  expect(computer.settings).not.toHaveProperty('loginItem')
  const toggle = (on: Page) => on.getByRole('switch', { name: '开机启动' })
  const openSettings = async (on: Page) => {
    await expect(on.getByRole('heading', { name: '项目' })).toBeVisible()
    await on.goto(`http://127.0.0.1:${computer.port}/settings/preferences`)
  }
  await openSettings(page)
  await expect(toggle(page)).not.toBeChecked()
  await toggle(page).click()
  await expect(toggle(page)).toBeChecked()
  expect(computer.settings).toHaveProperty('loginItem')
  await computer.leaveBy(() => computer.quit())

  const again = await computer.start()
  await openSettings(again)
  await expect(toggle(again)).toBeChecked()
  await again.getByRole('button', { name: '老张，外观设置' }).click()
  await again.getByRole('menuitem', { name: '重新选择这台电脑的用途…' }).click()
  await expect(again.getByText('这台电脑怎么用？')).toBeVisible()
  expect(computer.settings).not.toHaveProperty('loginItem')
  await computer.leaveBy(() => computer.quit())

  // 0.5.3 留下的设置。
  const use = { as: 'host', dataDir: computer.dataDir }
  writeFileSync(
    join(computer.directory, 'shell/settings.json'),
    JSON.stringify({ port: computer.port, use, opensAtLogin: true }),
  )
  const updated = await computer.start()
  await openSettings(updated)
  await expect(toggle(updated)).not.toBeChecked()
  expect(computer.settings).not.toHaveProperty('opensAtLogin')
})

test('只在应用里打开主机的页面，别的网址交给浏览器', async ({ computer }) => {
  const page = await computer.becomeHost()
  await page.evaluate(() => {
    location.href = 'https://example.com/a'
  })
  await expect.poll(() => computer.read('opened')).toEqual(['https://example.com/a'])
  await page.evaluate(() => {
    window.open('https://example.com/b')
    window.open('file:///etc/passwd')
    location.href = 'smb://nas/x'
  })
  await expect.poll(() => computer.read('opened')).toEqual(['https://example.com/a', 'https://example.com/b'])
  expect(computer.running.windows()).toHaveLength(1)
  expect(await page.evaluate(() => document.querySelector('h1')?.textContent)).toBe('项目')

  // 页面拿不到 Node，也拿不到自带页面的那几个功能。
  expect(
    await page.evaluate(() => [typeof (globalThis as Record<string, unknown>).require, 'local' in window]),
  ).toEqual(['undefined', false])
})

test('主机按系统的网络设置去 GitHub 看新版，代理不通就直接连；下载到的不对就不装，还能接着用', async ({
  computer,
  later,
}) => {
  const github = await startGithub()
  later(() => github.close())
  github.publish('99.0.0', Buffer.from('随便什么，没有签名'), ['能换外观了。'])
  const proxied: string[] = []
  const proxy = createServer().listen(0, '127.0.0.1')
  later(() => proxy.close())
  proxy.on('connect', (request, socket) => {
    proxied.push(request.url!)
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
  })
  await once(proxy, 'listening')
  computer.extra.FAKE_PROXY = `127.0.0.1:${(proxy.address() as AddressInfo).port}`
  computer.extra.FAKE_GITHUB = github.url

  const page = await computer.becomeHost()
  const arrow = page.getByRole('button', { name: '更新到 99.0.0' })
  // 页面隔一分钟才问一次主机，这里不等它。
  await expect(async () => {
    await page.reload()
    await expect(arrow).toBeVisible({ timeout: 1_000 })
  }).toPass()
  // 先按系统的代理走，只有主机去 GitHub 时走，页面访问主机不走。
  expect(new Set(proxied)).toEqual(new Set(['github.com:443']))
  await arrow.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('listitem')).toHaveText(['能换外观了。'])
  await dialog.getByRole('button', { name: '更新' }).click()
  await expect(page.getByText('没有更新成：这个文件不是 Plume 的更新包')).toBeVisible()
  await expect(arrow).toBeVisible()
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
})
