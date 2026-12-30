import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { api } from '@juben/contract'
import { targetOf, UPGRADE_PACKAGE_PATH } from '@juben/shell'
import { buildPackage } from '@juben/shell/upgrade'
import { expect, it, vi } from 'vitest'
import type { Fetch, ReleasePatience } from '../src/upgrade/releases.ts'
import { startGithub } from './fake-github.ts'
import { damage, startHost, startTeam, upgradeKeys } from './harness.ts'
import { later, temporaryDirectory } from './temporary.ts'

const HERE = targetOf(process)
const SIZE = 3_000_000

async function makePackage(version: string, target = HERE): Promise<Buffer<ArrayBuffer>> {
  const directory = temporaryDirectory()
  const [installer, file] = [join(directory, 'installer'), join(directory, 'package')]
  writeFileSync(installer, randomBytes(SIZE))
  await buildPackage(version, [{ target, shell: 'abcd', file: installer }], upgradeKeys.privateKey, file)
  return Buffer.from(readFileSync(file))
}
const stored = (dataDir: string) => readdirSync(join(dataDir, 'updates'))
/** 平时等很久的，测试时都不等。 */
const QUICK: Partial<ReleasePatience> = { silenceMs: 500, retryMs: [1, 1, 1] }

/** 用应用打开的主机，新版从假的 GitHub 取。 */
async function setUp({ patience = {}, ways }: { patience?: Partial<ReleasePatience>; ways?: Fetch[] } = {}) {
  const github = await startGithub()
  later(() => github.close())
  const install = vi.fn<(file: string) => void>()
  const options = { install, ways: ways ?? [github.fetch], releasePatience: { ...QUICK, ...patience } }
  const team = await startTeam(options)
  const { owner } = team
  const now = () => owner.call(api.upgrade)
  return {
    ...team,
    github,
    install,
    options,
    now,
    check: () => owner.call(api.checkUpgrade),
    /** 点更新，等到交给外壳去装，或者没有更新成。返回那时的样子。 */
    async upgrade() {
      await owner.call(api.installUpgrade)
      await vi.waitFor(async () => expect((await now()).news!.done).toBeNull(), { timeout: 10_000 })
      return now()
    },
  }
}

it('GitHub 上有新版时告诉管理员改了什么，不告诉别人；不比主机新的不提', async () => {
  const { github, check, invite } = await setUp()
  const file = await makePackage('1.1.0')
  github.publish('1.1.0', file, ['能换外观了。', '设置放到了一起。'])
  const { news, status } = await check()
  expect(news).toEqual({
    release: { version: '1.1.0', notes: ['能换外观了。', '设置放到了一起。'] },
    done: null,
    checkedAt: expect.any(String),
    failure: null,
  })
  // 还没有放到主机上。开着的旧页面只认得这几种。
  expect(status).toBe('current')
  for (const role of ['editor', 'viewer'] as const) {
    const other = await invite('小林', role)
    expect((await other.call(api.upgrade)).news).toBeNull()
    await expect(other.call(api.checkUpgrade)).rejects.toThrow('你的身份不能做这个操作')
  }

  for (const version of ['1.0.0', '0.9.0']) {
    github.publish(version, file)
    expect((await check()).news!.release).toBeNull()
  }
})

it('点一次更新：在后台下好，核对过，自己交给外壳去装；别人的应用也从主机取', async () => {
  const { github, check, owner, install, dataDir, now, invite } = await setUp()
  const file = await makePackage('1.1.0')
  github.publish('1.1.0', file)
  await check()
  const release = github.hold()
  expect((await owner.call(api.installUpgrade)).news!.done).toBe(0)
  await vi.waitFor(async () => expect((await now()).news!.done).toBeGreaterThan(0.4))
  const { news, status, reason } = await now()
  expect(news!.done).toBeLessThan(0.6)
  expect({ status, reason }).toEqual({ status: 'current', reason: null })
  // 又点了一次，不会再下一份。
  await owner.call(api.installUpgrade)
  expect(install).not.toHaveBeenCalled()

  release()
  await vi.waitFor(() => expect(install).toHaveBeenCalled())
  expect(github.starts).toEqual([0])
  await vi.waitFor(async () => expect((await now()).news!.done).toBeNull())
  // 已经放到主机上了，不再算没有下载的新版。
  expect(await now()).toMatchObject({ status: 'installing', package: { version: '1.1.0' }, news: { release: null } })
  expect(install.mock.calls).toEqual([[join(dataDir, 'updates', stored(dataDir)[0]!)]])
  expect(stored(dataDir)).toHaveLength(1)
  const viewer = await invite('观众', 'viewer')
  const got = Buffer.from(await (await viewer.fetch(UPGRADE_PACKAGE_PATH)).arrayBuffer())
  expect(got.equals(file)).toBe(true)
})

it('下载断了接着下，不从头来；对方不让接着下时才从头来', async () => {
  const { github, check, upgrade, install } = await setUp()
  const file = await makePackage('1.1.0')
  github.publish('1.1.0', file)
  await check()
  github.state.cutAfter = 1_000_000
  await upgrade()
  expect(install).toHaveBeenCalledOnce()
  expect(readFileSync(install.mock.calls[0]![0]).equals(file)).toBe(true)
  expect(github.starts).toHaveLength(4)
  expect(github.starts.toSorted((a, b) => a - b)).toEqual(github.starts)
  expect(github.starts[1]).toBeGreaterThan(0)

  const other = await setUp()
  other.github.publish('1.1.0', file)
  await other.check()
  other.github.state.canResume = false
  other.github.state.cutAfter = 2_000_000
  const upgrading = other.upgrade()
  await vi.waitFor(() => expect(other.github.starts.length).toBeGreaterThan(1))
  other.github.state.cutAfter = Infinity
  await upgrading
  expect(readFileSync(other.install.mock.calls[0]![0]).equals(file)).toBe(true)
})

it('一直下不动就停下，说明原因，不留下半个文件；新版还在，可以再点', async () => {
  const { github, check, upgrade, install, dataDir } = await setUp()
  github.publish('1.1.0', await makePackage('1.1.0'))
  await check()
  github.state.cutAfter = 0
  const { reason, news, status } = await upgrade()
  expect(reason).toBe('从 GitHub 下载新版时一直断线，没有下完。可以再试一次，或者把更新包放到主机上')
  expect(news!.release!.version).toBe('1.1.0')
  expect(status).toBe('current')
  expect(github.starts).toEqual([0, 0, 0, 0])
  expect(stored(dataDir)).toEqual([])

  github.state.cutAfter = Infinity
  expect(await upgrade()).toMatchObject({ status: 'installing', reason: null })
  expect(install).toHaveBeenCalledOnce()
})

it('下到的东西不对就不装：被改过、大小对不上、是旧版、没有适合这台电脑的', async () => {
  const { github, check, upgrade, install, dataDir } = await setUp()
  const good = await makePackage('1.1.0')
  const changed = Buffer.from(good)
  changed[changed.length - 1]! ^= 1
  const bad: [Buffer, string][] = [
    [changed, '更新包里的安装包和清单对不上，不能安装'],
    [Buffer.alloc(1000, '不是更新包'), '这个文件不是 Plume 的更新包'],
    [await makePackage('0.9.0'), '这个更新包是 0.9.0，比主机现在的 1.0.0 还旧'],
  ]
  for (const [file, reason] of bad) {
    github.publish('1.1.0', file)
    await check()
    expect((await upgrade()).reason).toBe(reason)
    expect(stored(dataDir)).toEqual([])
  }
  github.publish('1.1.0', good)
  for (const size of [good.length - 10, good.length + 10]) {
    github.state.news = { version: '1.1.0', notes: [], size }
    await check()
    expect((await upgrade()).reason).toBe('下载到的新版和说明的大小对不上，没有安装')
    expect(stored(dataDir)).toEqual([])
  }

  github.publish('1.1.0', await makePackage('1.1.0', 'other-computer'))
  await check()
  expect((await upgrade()).reason).toBe('更新包里没有适合主机那台电脑的安装包。')
  expect(install).not.toHaveBeenCalled()
})

it('一种办法连不上就换一种；都连不上时说明原因，上次看到的新版还在', async () => {
  const github = await startGithub()
  later(() => github.close())
  github.publish('1.1.0', await makePackage('1.1.0'))
  const broken = vi.fn<Fetch>(() => Promise.reject(new TypeError('fetch failed')))
  let isOffline = false
  const direct: Fetch = (url, init) => (isOffline ? broken(url, init) : github.fetch(url, init))
  const { check, upgrade, install } = await setUp({ ways: [broken, direct] })
  const first = (await check()).news!
  expect(first).toMatchObject({ release: { version: '1.1.0' }, failure: null })
  expect(broken).toHaveBeenCalled()

  isOffline = true
  expect((await check()).news).toEqual({ ...first, failure: '连不上 GitHub，看看主机那台电脑能不能上网' })
  isOffline = false
  expect((await check()).news!.failure).toBeNull()
  await upgrade()
  expect(install).toHaveBeenCalledOnce()
})

it('没有反应、太忙、没有发布过、回答的不是 GitHub，都说明白', async () => {
  const { github, check } = await setUp({ patience: { silenceMs: 50 } })
  const failure = async () => (await check()).news!.failure
  expect(await failure()).toBe('GitHub 上找不到 Plume 的新版，仓库可能改名了，或者不公开了')
  github.state.status = 503
  expect(await failure()).toBe('GitHub 太忙了，过一会儿再试')
  github.state.status = null
  const strange = [
    '<html>请先登录公司网络</html>',
    '{}',
    JSON.stringify({ version: '../../1.1.0', notes: [], size: 1 }),
    JSON.stringify({ version: '1.1.0', notes: [], size: 2 ** 40 }),
    JSON.stringify({ version: '1.1.0', notes: ['长'.repeat(100_000)], size: 1 }),
  ]
  for (const words of strange) {
    github.state.news = words
    expect(await failure(), words.slice(0, 60)).toBe('收到的不是 GitHub 的回答，看看主机那台电脑能不能上网')
  }
  github.state.isSilent = true
  expect(await failure()).toBe('连不上 GitHub，看看主机那台电脑能不能上网')
})

it('主机上已经放着这一版或者更新的，直接装，不去下载', async () => {
  const { github, check, owner, install } = await setUp()
  const file = await makePackage('1.2.0')
  github.publish('1.1.0', await makePackage('1.1.0'))
  await check()
  await owner.fetch(UPGRADE_PACKAGE_PATH, { method: 'POST', body: file })
  expect(await owner.call(api.installUpgrade)).toMatchObject({ status: 'installing', package: { version: '1.2.0' } })
  expect(install).toHaveBeenCalledOnce()
  expect(github.starts).toEqual([])
})

it('正在下载时自己放了更新包：不用再下了，等人再点更新', async () => {
  const { github, check, owner, install, now, dataDir } = await setUp()
  github.publish('1.1.0', await makePackage('1.1.0'))
  await check()
  github.hold()
  await owner.call(api.installUpgrade)
  await vi.waitFor(async () => expect((await now()).news!.done).toBeGreaterThan(0))
  const before = github.closed
  await owner.fetch(UPGRADE_PACKAGE_PATH, { method: 'POST', body: await makePackage('1.1.0') })
  await vi.waitFor(async () => expect((await now()).news!.done).toBeNull())
  expect(await now()).toMatchObject({ status: 'ready', reason: null, package: { version: '1.1.0' } })
  await vi.waitFor(() => expect(github.closed).toBeGreaterThan(before))
  expect(stored(dataDir)).toHaveLength(1)
  expect(install).not.toHaveBeenCalled()
})

it('剧本数据有损坏的地方时，一点更新就说，不用等下载完', async () => {
  const { dataDir, write, close, options, github } = await setUp()
  await write('第一集')
  await close()
  damage(join(dataDir, 'plume.db'), 'versions')
  github.publish('1.1.0', await makePackage('1.1.0'))
  const { owner, enter } = await startHost(dataDir, options)
  await enter()
  await owner.call(api.checkUpgrade)
  await expect(owner.call(api.installUpgrade)).rejects.toThrow('剧本数据有损坏的地方')
  expect(github.starts).toEqual([])
})

it('正在下载时主机要退出，马上停下，不留下半个文件', async () => {
  const { github, check, owner, now, close, dataDir, install } = await setUp({ patience: { silenceMs: 60_000 } })
  github.publish('1.1.0', await makePackage('1.1.0'))
  await check()
  github.hold()
  await owner.call(api.installUpgrade)
  await vi.waitFor(async () => expect((await now()).news!.done).toBeGreaterThan(0))
  const start = Date.now()
  await close()
  expect(Date.now() - start).toBeLessThan(3000)
  expect(stored(dataDir)).toEqual([])
  expect(install).not.toHaveBeenCalled()
})

it('打开时看一次，以后隔一阵自己再看；没有看成的早一点再看', async () => {
  const { github, now, close } = await setUp({ patience: { checkMs: 60_000, recheckMs: 20 } })
  await vi.waitFor(async () => expect((await now()).news!.failure).toContain('找不到'))
  github.publish('1.1.0', await makePackage('1.1.0'))
  await vi.waitFor(async () => expect((await now()).news!.release).not.toBeNull())
  const seen = github.checks
  await new Promise((done) => setTimeout(done, 150))
  expect(github.checks).toBe(seen)
  await close()

  const often = await setUp({ patience: { checkMs: 20, recheckMs: 20 } })
  often.github.publish('1.1.0', await makePackage('1.1.0'))
  await vi.waitFor(async () => expect((await often.now()).news!.failure).toBeNull())
  const before = often.github.checks
  await vi.waitFor(() => expect(often.github.checks).toBeGreaterThan(before + 3))
})

it('主机不是用应用打开的，自己更新不了，就不去看', async () => {
  const github = await startGithub()
  later(() => github.close())
  github.publish('1.1.0', await makePackage('1.1.0'))
  const { owner, dataDir } = await startTeam({ ways: [github.fetch] })
  expect((await owner.call(api.checkUpgrade)).news).toBeNull()
  await expect(owner.call(api.installUpgrade)).rejects.toThrow('主机已经是最新的了')
  expect(github.checks).toBe(0)
  expect(existsSync(join(dataDir, 'updates'))).toBe(true)
})
