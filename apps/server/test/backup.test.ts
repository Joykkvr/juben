import { execFile, execFileSync } from 'node:child_process'
import {
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { api, assetSchema, paths } from '@juben/contract'
import { newId } from '@juben/script'
import { databaseFile, findBackups, imageFile, infoFile, restoreBackup } from '@juben/shell/backup'
import Database from 'better-sqlite3'
import { expect, it, vi } from 'vitest'
import { makeBackup } from '../src/backup/make.ts'
import { PNG, startHost, startTeam, tamper, upload } from './harness.ts'
import type { Computer } from './harness.ts'
import { later, temporaryDirectory } from './temporary.ts'

const SHOTS = '## A · 室内\n\n**1（2.0s）** 门开了。\n\n**2（3.0s）** 他走出来。'

const backupOf = async (owner: Computer) => (await owner.call(api.hostStatus)).backup
/** 一直读到合适为止。vitest 自带的 poll 会把假的时钟往前拨，这里的时间要一动不动。 */
async function until<T>(read: () => Promise<T>, isRight: (value: T) => boolean): Promise<T> {
  const deadline = performance.now() + 10_000
  for (;;) {
    const value = await read()
    if (isRight(value)) return value
    if (performance.now() > deadline) throw new Error(`没有等到，现在是 ${JSON.stringify(value)}`)
    await wait(20)
  }
}
/** 等到没有在备份，返回这时候的情况。 */
const settled = (owner: Computer) =>
  until(
    () => backupOf(owner),
    ({ isRunning }) => !isRunning,
  )
const failed = (owner: Computer) =>
  until(
    () => backupOf(owner),
    ({ failure }) => failure !== null,
  )
async function backUp(owner: Computer) {
  await owner.call(api.backUp)
  return settled(owner)
}
const namesIn = async (directory: string) => (await findBackups(directory)).map(({ name }) => name)
/** 等到这个文件夹里有 count 份备份。 */
const reach = (directory: string, count: number) =>
  until(
    () => namesIn(directory),
    ({ length }) => length === count,
  )

/** 主机以为现在是这个时间（本地时间）。 */
function setClock(time: string): void {
  if (!vi.isFakeTimers()) {
    vi.useFakeTimers({ toFake: ['Date'] })
    later(() => void vi.useRealTimers())
  }
  vi.setSystemTime(new Date(time))
}

async function addImage(computer: Computer, extra: number): Promise<string> {
  const response = await upload(computer, Uint8Array.of(...PNG, extra))
  return assetSchema.parse(await response.json()).id
}

/** 数据库里的全部内容，一张表一张表地列出来。 */
function everything(dataDir: string) {
  const db = new Database(join(dataDir, 'plume.db'), { readonly: true })
  const tables = db.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all()
  const rows = tables.map((table) => [table, db.prepare(`SELECT * FROM "${table}" ORDER BY 1`).all()])
  db.close()
  return Object.fromEntries(rows) as Record<string, unknown[]>
}

it('备份后恢复到别的文件夹：全部内容都在，编号不变，旧的登录还能用', async () => {
  const backupDir = temporaryDirectory()
  const { owner, write, project, invite, hostId, dataDir, close } = await startTeam({ backupDir })
  const lin = await invite('小林', 'editor')
  const script = await write('第一集', SHOTS)
  const on = { params: { id: script.id } }
  const comment = { id: newId(), blockId: '0123456789abcdef', quote: '门开了', body: '这里太快了' }
  await lin.call(api.createComment, { ...on, body: comment })
  await owner.call(api.saveVersion, { ...on, body: { name: '给导演看的' } })
  await lin.call(api.submitScript, on)
  await owner.call(api.approveScript, on)
  await owner.call(api.trashScript, { params: { id: (await write('不要了')).id } })
  const image = await addImage(lin, 1)

  const { last, failure, isSameDisk } = await backUp(owner)
  expect(failure).toBeNull()
  expect(last).toMatchObject({ directory: backupDir, missingImages: 0 })
  expect(isSameDisk).toBe(true)
  const list = await owner.call(api.scripts, { params: { id: project.id } })
  await close()
  const before = everything(dataDir)
  // 「最近一次备份」是做完才记下的，备份里没有。
  before.settings = before.settings!.filter((row) => (row as { key: string }).key !== 'last_backup')

  const [backup] = await findBackups(backupDir)
  expect(backup).toMatchObject({ at: last!.at, teamName: '青禾', hostId, scripts: 1, version: '1.0.0' })
  const restored = join(temporaryDirectory(), '新主机')
  await restoreBackup(backupDir, backup!, restored)
  expect(everything(restored)).toEqual(before)

  const next = await startHost(restored)
  expect(next.hostId).toBe(hostId)
  const again = next.computer()
  again.cookie = lin.cookie
  expect((await again.call(api.me)).user.name).toBe('小林')
  expect(await again.call(api.scripts, { params: { id: project.id } })).toEqual(list)
  expect(await again.call(api.comments, on)).toMatchObject([{ body: '这里太快了', author: { name: '小林' } }])
  for (const path of [paths.asset(image), paths.thumbnail(image)]) expect((await again.fetch(path)).status).toBe(200)
  // 主机那台电脑用新的本机钥匙进来，还是原来的第一位管理员，不会让人重新起团队名。
  expect(await next.enter()).toMatchObject({ user: { name: '老张' }, teamName: '青禾' })
})

it('每天过了凌晨 3 点做一次；那时没开着，打开以后补做；还没有设置团队时不做', async () => {
  setClock('2026-12-29T10:00:00')
  const empty = await startHost(undefined, { backupCheckMs: 20 })
  await wait(150)
  expect(existsSync(join(empty.dataDir, 'backups'))).toBe(false)

  // 第一次什么都没有，马上做。
  await empty.enter()
  const directory = join(empty.dataDir, 'backups')
  expect(await reach(directory, 1)).toEqual(['2026-12-29 10.00.00'])
  setClock('2026-12-30T02:59:59')
  await wait(150)
  expect(await namesIn(directory)).toHaveLength(1)
  setClock('2026-12-30T03:00:00')
  await reach(directory, 2)
  setClock('2026-12-30T23:00:00')
  await wait(150)
  expect(await namesIn(directory)).toEqual(['2026-12-30 03.00.00', '2026-12-29 10.00.00'])
  await empty.close()

  setClock('2027-01-02T09:30:00')
  const next = await startHost(empty.dataDir, { backupCheckMs: 20 })
  expect((await reach(directory, 3))[0]).toBe('2027-01-02 09.30.00')
  await next.enter()
  await settled(next.owner)
  await next.close()

  // 重新打开不用再做；升级以后马上做一次。
  const reopened = await startHost(empty.dataDir, { backupCheckMs: 20 })
  await wait(150)
  await reopened.close()
  expect(await namesIn(directory)).toHaveLength(3)
  setClock('2027-01-02T09:40:00')
  await startHost(empty.dataDir, { backupCheckMs: 20, version: '1.1.0' })
  await reach(directory, 4)
})

it('找不到备份位置时说明原因，不会自己去建；隔 10 分钟再试；最近一次成功的时间一直看得到', async () => {
  setClock('2026-12-29T10:00:00')
  const place = join(temporaryDirectory(), 'NAS')
  const { owner, dataDir, close } = await startTeam({ backupDir: place, backupCheckMs: 20 })
  const reason = `找不到备份位置 ${place}，那块硬盘或 NAS 可能没有连上。`
  expect(await failed(owner)).toMatchObject({ last: null, failure: { at: new Date().toISOString(), reason } })
  expect(existsSync(place)).toBe(false)

  mkdirSync(place)
  setClock('2026-12-29T10:09:00')
  await wait(150)
  expect(await namesIn(place)).toEqual([])
  setClock('2026-12-29T10:10:00')
  await reach(place, 1)
  const { last, failure } = await settled(owner)
  expect(last?.at).toBe(new Date().toISOString())
  expect(failure).toBeNull()

  // 第二天 NAS 又没连上。重新打开以后，也还知道上次什么时候成功的。
  renameSync(place, `${place}-断开`)
  setClock('2026-12-30T03:00:00')
  expect(await failed(owner)).toMatchObject({ last, failure: { reason } })
  await close()
  const next = await startHost(dataDir, { backupDir: place })
  await next.enter()
  expect(await backupOf(next.owner)).toMatchObject({ last, failure: null, isRunning: false })
})

it('换了位置马上往那里备份一次，图片也全抄过去；原来的留着', async () => {
  const { owner, dataDir, backUpTo } = await startTeam()
  const image = await addImage(owner, 1)
  const nearby = join(dataDir, 'backups')
  expect(await backupOf(owner)).toMatchObject({ directory: nearby, isSameDisk: true, last: null })
  await backUp(owner)

  const place = temporaryDirectory()
  backUpTo(place)
  expect(await backupOf(owner)).toMatchObject({ directory: place, isRunning: true, last: { directory: nearby } })
  expect(await settled(owner)).toMatchObject({ last: { directory: place }, failure: null })
  for (const directory of [nearby, place]) {
    expect(await namesIn(directory)).toHaveLength(1)
    expect(existsSync(join(directory, imageFile(image)))).toBe(true)
  }

  // 正在往一个位置做的时候又换了，做完的是最后那个。
  const other = temporaryDirectory()
  await owner.call(api.backUp)
  backUpTo(other)
  expect(await settled(owner)).toMatchObject({ directory: other, last: { directory: other }, failure: null })
})

it('图片只抄新的；主机上已经没有或者坏了的，说有几张，别的照样备份', async () => {
  const { owner, dataDir } = await startTeam()
  const first = await addImage(owner, 1)
  await backUp(owner)
  const kept = join(dataDir, 'backups', imageFile(first))
  const { ino, mtimeMs } = statSync(kept)

  const [second, lost, broken] = [await addImage(owner, 2), await addImage(owner, 3), await addImage(owner, 4)]
  rmSync(join(dataDir, imageFile(lost)))
  writeFileSync(join(dataDir, imageFile(broken)), '坏了')
  expect(await backUp(owner)).toMatchObject({ last: { missingImages: 2 }, failure: null })
  expect(statSync(kept)).toMatchObject({ ino, mtimeMs })
  expect(existsSync(join(dataDir, 'backups', imageFile(second)))).toBe(true)
  expect(existsSync(join(dataDir, 'backups', imageFile(broken)))).toBe(false)

  // 又找回来了，下次就补上。
  writeFileSync(join(dataDir, imageFile(lost)), Uint8Array.of(...PNG, 3))
  expect((await backUp(owner)).last?.missingImages).toBe(1)
})

it('备份里的图片坏了会从主机上补：缺了一截的下次就补，内容变了的一个月里轮得到', async () => {
  const { owner, dataDir } = await startTeam()
  const [cut, changed] = [await addImage(owner, 1), await addImage(owner, 2)]
  await backUp(owner)
  const directory = join(dataDir, 'backups')
  const kept = (id: string) => join(directory, imageFile(id))
  const isGood = (id: string) => readFileSync(kept(id)).equals(readFileSync(join(dataDir, imageFile(id))))
  writeFileSync(kept(cut), '')
  writeFileSync(kept(changed), readFileSync(kept(changed)).fill(0, 20, 30))
  expect((await backUp(owner)).last?.missingImages).toBe(0)
  expect(isGood(cut)).toBe(true)

  for (let day = 1; day <= 28; day++) {
    await makeBackup({ dataDir, directory, at: new Date(2027, 1, day).toISOString(), version: '1.0.0' })
  }
  expect(isGood(changed)).toBe(true)
})

it('留最近 30 天的，没有备份的日子不算；没做完的也清掉；另一台主机的和别的文件不动', async () => {
  const place = temporaryDirectory()
  setClock('2026-12-20T12:00:00')
  const { owner } = await startTeam({ backupDir: place })
  await backUp(owner)
  await backUp(owner)
  // 同一秒做的两份都在。
  const today = await namesIn(place)
  expect(today.sort()).toEqual(['2026-12-20 12.00.00', '2026-12-20 12.00.01'])

  const [info] = await findBackups(place)
  const add = (name: string, day: string, hostId = info!.hostId) => {
    writeFileSync(join(place, infoFile(name)), JSON.stringify({ ...info, at: `${day}T04:00:00.000Z`, hostId }))
    writeFileSync(join(place, databaseFile(name)), '')
    return name
  }
  // 九月份每天一份，后来电脑两个多月没开。
  const days = Array.from({ length: 30 }, (_, index) => `2026-09-${String(index + 1).padStart(2, '0')}`)
  const september = days.map((day) => add(`${day} 12.00.00`, day))
  // 另一台主机也备份到这里。
  const others = add('2026-01-01 12.00.00', '2026-01-01', newId())
  // 昨天以前没做完的，和正在做的。
  const [stale, fresh] = [databaseFile('2026-12-01 03.00.00'), databaseFile('2026-12-21 11.59.00')]
  for (const name of [stale, `${stale}.part`, fresh, '合同.docx']) writeFileSync(join(place, name), '')
  const at = (time: string) => [new Date(time), new Date(time)] as const
  for (const name of [stale, `${stale}.part`, '合同.docx']) {
    utimesSync(join(place, name), ...at('2026-12-01T03:00:00'))
  }
  utimesSync(join(place, fresh), ...at('2026-12-21T11:59:00'))

  setClock('2026-12-21T12:00:00')
  expect((await backUp(owner)).failure).toBeNull()
  // 今天、昨天，加上九月份的 28 天。
  const kept = ['2026-12-21 12.00.00', ...today, ...september.slice(2), others]
  const files = kept.flatMap((name) => [databaseFile(name), infoFile(name)])
  expect(readdirSync(place).sort()).toEqual([...files, fresh, '合同.docx'].sort())

  // 主板电池没电，电脑的时间退到了很早以前：刚做好的也不能当成旧的清掉。
  setClock('2020-01-01T00:00:10')
  expect((await backUp(owner)).failure).toBeNull()
  expect(await namesIn(place)).toContain('2020-01-01 00.00.10')
})

it('有剧本坏了时照样备份，说是哪一份；以前的先不清理，免得把好的也清掉；移到回收站就不管它了', async () => {
  setClock('2026-12-29T12:00:00')
  const { owner, write, dataDir } = await startTeam()
  const { id } = await write('第一集', SHOTS)
  await write('第二集', SHOTS)
  expect((await backUp(owner)).last?.damagedScripts).toEqual([])
  const place = join(dataDir, 'backups')
  const [info] = await findBackups(place)
  for (let day = 1; day <= 30; day++) {
    const name = `2026-11-${String(day).padStart(2, '0')} 12.00.00`
    writeFileSync(join(place, infoFile(name)), JSON.stringify({ ...info, at: `${name.slice(0, 10)}T04:00:00.000Z` }))
    writeFileSync(join(place, databaseFile(name)), '')
  }

  // 只坏了一个字节，数据库自己看不出来。
  tamper(dataDir, "UPDATE script_docs SET state = CAST(state || 'x' AS BLOB) WHERE script_id = ?", id)
  expect(await backUp(owner)).toMatchObject({ last: { damagedScripts: ['第一集'] }, failure: null })
  expect(await namesIn(place)).toHaveLength(32)

  await owner.call(api.trashScript, { params: { id } })
  expect((await backUp(owner)).last?.damagedScripts).toEqual([])
  // 今天的三份，加上十一月最近的 29 天。
  expect(await namesIn(place)).toHaveLength(32)
  expect(await namesIn(place)).not.toContain('2026-11-01 12.00.00')
})

it('数据库有损坏时不算备份，以前的都留着；坏到打不开时主机说明原因，原来的文件不动', async () => {
  const { owner, write, dataDir, close } = await startTeam()
  await write('第一集', SHOTS)
  await backUp(owner)
  await close()
  const file = join(dataDir, 'plume.db')
  const directory = join(dataDir, 'backups')
  const bytes = readFileSync(file)
  writeFileSync(file, Buffer.from(bytes).fill(0xff, 3 * 4096, 6 * 4096))
  const job = { dataDir, directory, at: '2027-03-01T03:00:00.000Z', version: '1.0.0' }
  await expect(makeBackup(job)).rejects.toThrow('剧本数据有损坏的地方')
  expect(await namesIn(directory)).toHaveLength(1)
  expect(readdirSync(dataDir)).not.toContain('.backing-up')

  const garbage = Buffer.alloc(bytes.length, 7)
  writeFileSync(file, garbage)
  await expect(startHost(dataDir)).rejects.toThrow('剧本数据损坏了，打不开')
  expect(readFileSync(file).equals(garbage)).toBe(true)
})

it('备份做到一半时关掉主机，不出错；半截的不算备份，下次照样能做', async () => {
  const { owner, dataDir, close } = await startTeam()
  for (let extra = 0; extra < 20; extra++) await addImage(owner, extra)
  await owner.call(api.backUp)
  await close()
  const next = await startHost(dataDir)
  await next.enter()
  expect((await backUp(next.owner)).failure).toBeNull()
  const directory = join(dataDir, 'backups')
  for (const backup of await findBackups(directory)) {
    expect(await restoreBackup(directory, backup, join(temporaryDirectory(), '恢复'))).toEqual({ damagedImages: 0 })
  }
})

// 读一个没有人写的管道会一直等着，和硬盘、NAS 卡死了一样。
it.skipIf(process.platform === 'win32')(
  '备份卡住时大家照常用，管理员看得到原因；又动起来就接着做完；主机关得掉',
  async () => {
    setClock('2026-12-29T10:00:00')
    const place = temporaryDirectory()
    const { owner, write, dataDir, close } = await startTeam({ backupDir: place, backupCheckMs: 20 })
    await reach(place, 1)
    await settled(owner)
    /** 返回的函数让它动起来。 */
    const jam = async (extra: number) => {
      const file = join(dataDir, imageFile(await addImage(owner, extra)))
      rmSync(file)
      execFileSync('mkfifo', [file])
      await owner.call(api.backUp)
      await wait(300)
      return () => writeFile(file, Uint8Array.of(...PNG, extra))
    }

    const release = await jam(1)
    expect(await backupOf(owner)).toMatchObject({ isRunning: true, failure: null })
    for (let time = 1; time <= 5; time++) await write(`第 ${time} 集`, SHOTS)
    setClock('2026-12-29T10:10:01')
    const { isRunning, failure } = await failed(owner)
    expect(isRunning).toBe(true)
    expect(failure?.reason).toContain(`备份位置 ${place} 一直没有反应`)
    await release()
    expect(await settled(owner)).toMatchObject({ failure: null, last: { missingImages: 0 } })

    const releaseAgain = await jam(2)
    const start = performance.now()
    await close()
    expect(performance.now() - start).toBeLessThan(4_000)
    await releaseAgain()
  },
)

it.skipIf(process.platform === 'win32')('备份位置卡死了，换一个马上就能用，不用等原来的', async () => {
  const { owner, backUpTo } = await startTeam()
  const stuck = temporaryDirectory()
  const image = imageFile(await addImage(owner, 1))
  const pipe = join(stuck, `${image}.part`)
  mkdirSync(dirname(pipe), { recursive: true })
  execFileSync('mkfifo', [pipe])
  backUpTo(stuck)
  await wait(300)
  expect(await backupOf(owner)).toMatchObject({ directory: stuck, isRunning: true })

  const place = temporaryDirectory()
  backUpTo(place)
  expect(await settled(owner)).toMatchObject({ directory: place, last: { directory: place }, failure: null })
  expect(existsSync(join(place, image))).toBe(true)
  // 原来的又能写了，也不再往下做。
  closeSync(openSync(pipe, constants.O_RDONLY | constants.O_NONBLOCK))
  await wait(200)
  expect(await namesIn(stuck)).toEqual([])
})

it.skipIf(process.platform === 'win32')('清理以前的备份时卡住了，图片和别的页面照常打得开', async () => {
  const place = temporaryDirectory()
  const { owner } = await startTeam({ backupDir: place })
  const image = await addImage(owner, 1)
  await backUp(owner)
  const pipes = Array.from({ length: 8 }, (_, index) => {
    const name = `2026-11-0${index + 1} 03.00.00`
    writeFileSync(join(place, databaseFile(name)), '')
    execFileSync('mkfifo', [join(place, infoFile(name))])
    return join(place, infoFile(name))
  })
  /** 有人打开来写又关上，正等着读的就读到头了。 */
  const release = () => {
    for (const pipe of pipes) {
      try {
        closeSync(openSync(pipe, constants.O_WRONLY | constants.O_NONBLOCK))
      } catch {
        // 还没有轮到读它。
      }
    }
  }
  await owner.call(api.backUp)
  // 新的一份做好以后才清理。这里不能去读说明文件，不然测试自己也卡住。
  const count = () => Promise.resolve(readdirSync(place).filter((name) => name.endsWith(infoFile(''))).length)
  await until(count, (files) => files === 10)
  await wait(200)
  const answer = Promise.all([owner.fetch(paths.asset(image)), backupOf(owner)])
  const isOpen = await Promise.race([answer.then(() => true), wait(2_000, false)])
  const timer = setInterval(release, 10)
  await settled(owner)
  clearInterval(timer)
  expect(isOpen).toBe(true)
})

it('只有管理员能叫主机备份', async () => {
  const { computer, invite } = await startTeam()
  await expect(computer().call(api.backUp)).rejects.toMatchObject({ code: 'unauthorized' })
  await expect((await invite('小林', 'editor')).call(api.backUp)).rejects.toMatchObject({ code: 'forbidden' })
  await (await invite('阿青', 'admin')).call(api.backUp)
})

// 用一个小磁盘映像当另一块硬盘。
it.runIf(process.platform === 'darwin')('放在另一块硬盘上就不提醒了；装不下、拔掉时说明原因', async () => {
  const image = join(temporaryDirectory(), 'disk.dmg')
  const disk = temporaryDirectory()
  // 主机也在这个进程里，等的时候不能把它卡住。
  const hdiutil = (...args: string[]) => promisify(execFile)('hdiutil', args)
  await hdiutil('create', '-size', '12m', '-fs', 'HFS+', '-volname', 'Plume 测试', image)
  await hdiutil('attach', '-nobrowse', '-noautoopen', '-mountpoint', disk, image)
  const backupDir = join(disk, '备份')
  const eject = async () => void (existsSync(backupDir) && (await hdiutil('detach', '-force', disk)))
  later(eject)
  mkdirSync(backupDir)

  const { owner } = await startTeam({ backupDir })
  expect(await backUp(owner)).toMatchObject({ isSameDisk: false, failure: null, last: { directory: backupDir } })
  writeFileSync(join(disk, '占地方'), Buffer.alloc(statfsSync(disk).bavail * statfsSync(disk).bsize - 100_000))
  expect((await backUp(owner)).failure?.reason).toMatch(/^备份位置的空间不够，还差 \d+ MB。$/)
  await eject()
  expect((await backUp(owner)).failure?.reason).toContain('找不到备份位置')
})
