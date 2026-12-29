import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { buildPackage, checkPackage, compareVersions, extractInstaller, peekPackage } from '../src/upgrade.ts'

const directory = mkdtempSync(join(tmpdir(), 'plume-package-'))
afterAll(() => rmSync(directory, { recursive: true, force: true }))
const at = (name: string) => join(directory, name)

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
// 比读文件时一次读的 64 KB 大，才会分成几块。
const mac = randomBytes(300_000)
const windows = randomBytes(200_001)
let good: Buffer

beforeAll(async () => {
  writeFileSync(at('mac'), mac)
  writeFileSync(at('win'), windows)
  const installers = [
    { target: 'darwin-arm64', shell: 'aaaa', file: at('mac') },
    { target: 'win32-x64', shell: 'bbbb', file: at('win') },
  ]
  await buildPackage('0.4.0', installers, privateKey, at('good'))
  good = readFileSync(at('good'))
})

/** 改动一处以后另存。 */
function broken(name: string, change: (bytes: Buffer) => Buffer | void): string {
  const bytes = Buffer.from(good)
  writeFileSync(at(name), change(bytes) ?? bytes)
  return at(name)
}
const extract = (file: string, target: string, onProgress?: (done: number) => void) =>
  extractInstaller(createReadStream(file), publicKey, target, at('out'), onProgress)

it('打好的升级包能通过核对，两个系统各取出自己的安装包，一个字节都不差', async () => {
  expect(await checkPackage(at('good'), publicKey)).toEqual(await peekPackage(at('good'), publicKey))
  const manifest = await extract(at('good'), 'darwin-arm64')
  expect(manifest.version).toBe('0.4.0')
  expect(manifest.installers.map(({ target, shell, size }) => [target, shell, size])).toEqual([
    ['darwin-arm64', 'aaaa', 300_000],
    ['win32-x64', 'bbbb', 200_001],
  ])
  expect(readFileSync(at('out')).equals(mac)).toBe(true)

  const progress: number[] = []
  await extract(at('good'), 'win32-x64', (done) => progress.push(done))
  expect(readFileSync(at('out')).equals(windows)).toBe(true)
  expect(progress).toEqual([...progress].sort((a, b) => a - b))
  expect(progress.at(-1)).toBe(1)
})

it('不是升级包、签名不对、改过、不完整的都不收，也不留下半截文件', async () => {
  const version = good.indexOf('0.4.0')
  const cases: [string, RegExp][] = [
    [at('mac'), /不是 Plume 的升级包/],
    // 有人把清单里的版本号改了。
    [broken('version', (bytes) => void bytes.write('9.9.9', version)), /签名不对/],
    // 清单没动，把安装包换掉了。
    [broken('payload', (bytes) => void (bytes[good.length - 5]! ^= 1)), /对不上/],
    [broken('short', (bytes) => bytes.subarray(0, -1)), /不完整/],
    [broken('head', (bytes) => bytes.subarray(0, 20)), /不完整/],
    [broken('empty', () => Buffer.alloc(0)), /不完整/],
    [broken('length', (bytes) => void bytes.writeUInt32LE(4_000_000_000, 8)), /不完整/],
  ]
  for (const [file, reason] of cases) {
    await expect(checkPackage(file, publicKey), file).rejects.toThrow(reason)
    await expect(extract(file, 'win32-x64'), file).rejects.toThrow(reason)
    expect(existsSync(at('out')), file).toBe(false)
  }
  const longer = broken('longer', (bytes) => Buffer.concat([bytes, Buffer.from('x')]))
  await expect(checkPackage(longer, publicKey)).rejects.toThrow('多出了内容')

  const { publicKey: other } = generateKeyPairSync('ed25519')
  await expect(peekPackage(at('good'), other)).rejects.toThrow('签名不对')
  await expect(extract(at('good'), 'linux-x64')).rejects.toThrow('没有适合这台电脑的安装包')
})

it('排在前面的安装包坏了，也不会取后面的', async () => {
  const file = broken('first', (bytes) => void (bytes[good.length - windows.length - 1]! ^= 1))
  await expect(extract(file, 'win32-x64')).rejects.toThrow('对不上')
})

it('按数字比版本', () => {
  expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
  expect(compareVersions('0.3.0', '0.3.1')).toBeLessThan(0)
  expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
})
