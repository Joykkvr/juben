import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { api, assetSchema } from '@juben/contract'
import { imageFile } from '@juben/shell/backup'
import { expect, it } from 'vitest'
import { Computer, onDisk, OWNER_KEY, PNG, upload } from './harness.ts'
import { open, textOf, until } from './peer.ts'
import { later, temporaryDirectory } from './temporary.ts'

const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url))

/** 像真的使用时那样，用命令行启动主机。 */
async function launch(dataDir: string, port: number) {
  const child = spawn(process.execPath, [MAIN, '--data', dataDir, '--port', String(port), '--owner-key', OWNER_KEY])
  later(() => void child.kill('SIGKILL'))
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))
  const exited = once(child, 'exit')
  await until(() => output.includes('/owner#') || child.exitCode !== null, '主机启动', 10_000)
  return { child, exited, output: () => output, port: Number(/127\.0\.0\.1:(\d+)/.exec(output)?.[1]) }
}

async function prepare() {
  const dataDir = temporaryDirectory()
  const host = await launch(dataDir, 0)
  const owner = new Computer(host.port)
  await owner.call(api.owner, {
    body: { key: OWNER_KEY, deviceName: '主机', setup: { teamName: '青禾', name: '老张' } },
  })
  const project = await owner.call(api.createProject, { body: { name: '出游' } })
  const script = await owner.call(api.createScript, { body: { projectId: project.id, title: '重启' } })
  return { dataDir, host, owner, peer: await open(owner, script.id).ready(), script }
}

it('强制结束主机再启动，页面自动连回来，没存进硬盘的内容也补上', async () => {
  const { dataDir, host, owner, peer, script } = await prepare()
  peer.type(0, '已经存好的。')
  await peer.saved()
  peer.type(0, '刚写还没存的。')
  host.child.kill('SIGKILL')
  await host.exited
  peer.type(0, '断线时写的。')
  await launch(dataDir, host.port)
  await until(
    () => peer.closes.length > 0 && peer.provider.synced && !peer.provider.hasUnsyncedChanges,
    '重新连上',
    10_000,
  )
  const fresh = await open(owner, script.id).ready()
  expect(fresh.text).toBe(peer.text)
  expect(fresh.text).toContain('已经存好的。刚写还没存的。断线时写的。')
}, 30_000)

// Windows 没有「请退出」这种信号，只能直接结束程序。安装包里由窗口关闭来触发，第三份计划另测。
it.skipIf(process.platform === 'win32').each(['SIGTERM', 'SIGHUP'] as const)(
  '正常退出、关掉终端窗口之前，先存好最后写的内容（%s）',
  async (signal) => {
    const { dataDir, host, peer, script } = await prepare()
    peer.type(0, '最后一句。')
    await until(() => !peer.provider.hasUnsyncedChanges, '送到主机')
    host.child.kill(signal)
    const [code] = await host.exited
    expect(code).toBe(0)
    // 直接看硬盘。窗口还开着，重新启动主机的话它会把内容补送一遍，就看不出有没有存了。
    expect(textOf(onDisk(dataDir, script.id).doc)).toContain('最后一句。')
  },
  30_000,
)

// 读一个没有人写的管道会一直等着，和 NAS 突然没有反应一样。
it.skipIf(process.platform === 'win32')(
  '备份卡住时也能存好再退出，不用等 NAS 有反应',
  async () => {
    const { dataDir, host, owner, peer, script } = await prepare()
    const { id } = assetSchema.parse(await (await upload(owner, PNG)).json())
    const file = join(dataDir, imageFile(id))
    rmSync(file)
    execFileSync('mkfifo', [file])
    await owner.call(api.backUp)
    // 等它真的读到那张图片。
    await wait(1_000)
    peer.type(0, '最后一句。')
    await until(() => !peer.provider.hasUnsyncedChanges, '送到主机')
    expect((await owner.call(api.hostStatus)).backup.isRunning).toBe(true)
    host.child.kill('SIGTERM')
    await until(() => host.child.exitCode !== null || host.child.signalCode !== null, '主机退出', 8_000)
    expect(textOf(onDisk(dataDir, script.id).doc)).toContain('最后一句。')
  },
  30_000,
)

it('端口被占用时说明原因并退出', async () => {
  const { host } = await prepare()
  const second = await launch(temporaryDirectory(), host.port)
  expect((await second.exited)[0]).toBe(1)
  expect(second.output()).toContain(`端口 ${host.port} 被别的程序占用了`)
}, 30_000)
