import { api } from '@juben/contract'
import { expect, test } from './shell.ts'

test('粘贴邀请链接加入；关掉窗口就退出；再打开自动登录', async ({ computer, remote }) => {
  const page = await computer.start()
  await page.getByRole('button', { name: '加入已有的主机' }).click()
  await page.getByLabel('邀请链接').fill('随便写的')
  await page.getByRole('button', { name: '加入', exact: true }).click()
  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('这不是邀请链接')

  await page.getByLabel('邀请链接').fill(`点这个加入：${await remote.invite('小林')} 7 天内有效`)
  await page.getByRole('button', { name: '加入', exact: true }).click()
  await expect(page.getByRole('heading', { name: '加入「青禾」' })).toBeVisible()
  await page.getByRole('button', { name: '加入' }).click()
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()

  await computer.leaveBy(() => computer.closeWindow())
  const reopened = await computer.start()
  await expect(reopened.getByRole('heading', { name: '项目' })).toBeVisible()
  await expect(reopened.getByRole('button', { name: /小林/ })).toBeVisible()
})

test('连不上主机时说明，主机回来后自动进去；换了地址填新的，不用重新加入', async ({ computer, remote }) => {
  await computer.join(await remote.invite('小林'))
  await computer.leaveBy(() => computer.closeWindow())

  await remote.stop()
  const reopened = await computer.start()
  await expect(reopened.getByText('连不上主机')).toBeVisible()
  await expect(reopened.getByText(`主机的地址：${remote.url}`)).toBeVisible()
  await remote.start()
  await expect(reopened.getByRole('heading', { name: '项目' })).toBeVisible()

  // 主机换到别的地址。刷新页面打不开，回到提示页。
  await remote.stop()
  remote.port += 1
  await remote.start()
  await reopened.reload().catch(() => {})
  await reopened.getByLabel('主机换了地址？').fill(`127.0.0.1:${remote.port}`)
  await reopened.getByRole('button', { name: '用这个地址' }).click()
  await expect(reopened.getByRole('heading', { name: '项目' })).toBeVisible()
  await expect(reopened.getByRole('button', { name: /小林/ })).toBeVisible()
  expect(computer.settings).toMatchObject({ use: { as: 'member', url: remote.url } })
})

test('填的新地址是另一台主机时不能用；端口上不是 Plume 时说明', async ({ computer, remote, newComputer }) => {
  const other = await newComputer()
  await other.becomeHost()
  const page = await computer.join(await remote.invite('小林'))
  await remote.stop()
  await page.reload().catch(() => {})
  await page.getByLabel('主机换了地址？').fill(`127.0.0.1:${other.port}`)
  await page.getByRole('button', { name: '用这个地址' }).click()
  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('这是另一台主机')
  // 每隔几秒自动重试一次，不会清掉正在填的地址和原因。
  await page.waitForTimeout(6000)
  await expect(page.getByLabel('主机换了地址？')).toHaveValue(`127.0.0.1:${other.port}`)
  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('这是另一台主机')
})

test('被移出以后，在应用里粘贴新的邀请链接就能再进来', async ({ computer, remote }) => {
  const page = await computer.join(await remote.invite('小林'))
  const member = (await remote.call(api.members)).find(({ name }) => name === '小林')!
  await remote.call(api.updateMember, { params: { id: member.id }, body: { disabled: true } })
  await page.reload()
  await expect(page.getByRole('heading', { name: '这台电脑还没有加入' })).toBeVisible()
  await page.getByLabel('邀请链接').fill(await remote.invite('小陈'))
  await page.getByRole('button', { name: '加入' }).click()
  await expect(page.getByRole('heading', { name: '加入「青禾」' })).toBeVisible()
  await expect(page.getByLabel('给这台电脑起个名字')).toHaveValue(/上的 Plume$/)
  await page.getByRole('button', { name: '加入' }).click()
  await expect(page.getByRole('button', { name: /小陈/ })).toBeVisible()
})

test('页面上有没存好的内容时，关窗口前会问', async ({ computer, remote }) => {
  const page = await computer.join(await remote.invite('小林'))
  // 什么时候算没存好由剧本页决定，那边另有测试。这里只看外壳照不照办。
  await page.evaluate(() => window.addEventListener('beforeunload', (event) => event.preventDefault()))
  await page.getByRole('heading', { name: '项目' }).click()
  await computer.answer(0)
  await computer.closeWindow()
  await expect.poll(() => computer.read('asked')).toEqual(['还有内容没有存到主机'])
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()

  await computer.answer(1)
  await computer.leaveBy(() => computer.closeWindow())
})
