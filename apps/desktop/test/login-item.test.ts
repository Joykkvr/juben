import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

/** 假的系统：登记了没有、让不让登记，都记在这里。 */
const system = vi.hoisted(() => ({
  directory: '',
  version: '1.0.0',
  isPackaged: true,
  isOn: false,
  /** 用户在系统设置、任务管理器里关掉的，应用自己打不开。 */
  isDenied: false,
  asked: [] as unknown[],
}))

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return system.isPackaged
    },
    getVersion: () => system.version,
    getPath: () => system.directory,
    getLoginItemSettings: () => ({
      openAtLogin: system.isOn && (process.platform === 'win32' || !system.isDenied),
      executableWillLaunchAtLogin: system.isOn && !system.isDenied,
    }),
    setLoginItemSettings: (wanted: { openAtLogin: boolean }) => {
      system.asked.push(wanted)
      system.isOn = wanted.openAtLogin
    },
  },
}))

const file = () => join(system.directory, 'settings.json')
const saved = () => JSON.parse(readFileSync(file(), 'utf8')) as Record<string, unknown>
/** 像重新打开应用那样，从头读一遍设置。 */
async function start(version = system.version) {
  system.version = version
  vi.resetModules()
  const { checkLoginItem, isOpenAtLogin, setOpenAtLogin } = await import('../src/login-item.ts')
  checkLoginItem()
  return { isOpenAtLogin, setOpenAtLogin }
}
const { platform } = process
const pretendToBe = (value: string) => Object.defineProperty(process, 'platform', { value })

beforeEach(() => {
  const directory = mkdtempSync(join(tmpdir(), 'plume-login-'))
  Object.assign(system, { directory, version: '1.0.0', isPackaged: true, isOn: false, isDenied: false, asked: [] })
  vi.stubEnv('PLUME_SHELL_DIR', undefined)
  pretendToBe('darwin')
})
afterEach(() => {
  vi.unstubAllEnvs()
  pretendToBe(platform)
})

test('用户没有打开过，就不登记', async () => {
  const { isOpenAtLogin } = await start()
  expect(isOpenAtLogin()).toBe(false)
  await start('1.1.0')
  expect(system.asked).toEqual([])
})

test('打开就登记，关掉就去掉', async () => {
  const { isOpenAtLogin, setOpenAtLogin } = await start()
  setOpenAtLogin(true)
  expect(isOpenAtLogin()).toBe(true)
  expect(system.asked).toEqual([{ openAtLogin: true, args: ['--hidden'] }])

  const again = await start()
  expect(again.isOpenAtLogin()).toBe(true)
  expect(system.asked).toHaveLength(1)
  again.setOpenAtLogin(false)
  expect(again.isOpenAtLogin()).toBe(false)
  await start('1.1.0')
  expect(system.isOn).toBe(false)
})

test('以前没问过就登记的，去掉一次；之后用户自己打开的不动', async () => {
  system.isOn = true
  writeFileSync(file(), JSON.stringify({ port: 5190, opensAtLogin: true }))
  const { isOpenAtLogin, setOpenAtLogin } = await start()
  expect(isOpenAtLogin()).toBe(false)
  expect(saved()).toEqual({ port: 5190 })

  setOpenAtLogin(true)
  expect((await start()).isOpenAtLogin()).toBe(true)
  expect((await start('1.1.0')).isOpenAtLogin()).toBe(true)
})

test('换成新版以后系统不认了，就再登记一次；没换版本却没有了，是用户在系统里去掉的，不再登记', async () => {
  const { setOpenAtLogin } = await start()
  setOpenAtLogin(true)
  system.isOn = false
  expect((await start('1.1.0')).isOpenAtLogin()).toBe(true)

  system.isOn = false
  expect((await start('1.1.0')).isOpenAtLogin()).toBe(false)
  expect((await start('1.2.0')).isOpenAtLogin()).toBe(false)
})

test('系统不让登记时，说清楚去哪里打开', async () => {
  system.isDenied = true
  const mac = await start()
  expect(() => mac.setOpenAtLogin(true)).toThrow('「系统设置 → 通用 → 登录项」')
  expect(mac.isOpenAtLogin()).toBe(false)
  pretendToBe('win32')
  const windows = await start()
  expect(() => windows.setOpenAtLogin(true)).toThrow('「设置 → 应用 → 启动」')
})

test('Windows 上在任务管理器里关掉的，看得出来，更新以后也不再打开', async () => {
  pretendToBe('win32')
  const { isOpenAtLogin, setOpenAtLogin } = await start()
  setOpenAtLogin(true)
  expect(isOpenAtLogin()).toBe(true)
  system.isDenied = true
  expect(isOpenAtLogin()).toBe(false)
  await start('1.1.0')
  expect(system.asked).toHaveLength(1)
})

test('开发和测试时只记着，不去动系统', async () => {
  vi.stubEnv('PLUME_SHELL_DIR', system.directory)
  const { isOpenAtLogin, setOpenAtLogin } = await start()
  expect(isOpenAtLogin()).toBe(false)
  setOpenAtLogin(true)
  expect(isOpenAtLogin()).toBe(true)
  expect((await start('1.1.0')).isOpenAtLogin()).toBe(true)
  expect(system.asked).toEqual([])
})
