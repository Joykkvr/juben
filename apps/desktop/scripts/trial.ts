/**
 * 安装试验：把安装包真的装上，走一遍用户会走的路。发新版之前，Mac 和 Windows 各跑一次。
 *
 *   pnpm package 0.3.0 && pnpm package
 *   node apps/desktop/scripts/trial.ts 0.3.0 [新版的更新包]
 *
 * 新版就是根目录 package.json 里的版本。旧版的代码和它一样，只是版本号小一点，用来试更新。
 * 新版要后打，因为要用 dist/host 里的主机。不写更新包就用临时的钥匙现做；写了的话，旧版的更新包要放在它旁边。
 *
 * 在自己的 Mac 上装到临时文件夹，什么都不登记。在 GitHub 的电脑上装到正式的位置，连开机启动一起核对。
 */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, openAsBlob, readdirSync, readFileSync } from 'node:fs'
import { realpathSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import type { AddressInfo } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createServer } from 'node:tls'
import { api, createClient } from '@juben/contract'
import { compareVersions, DATABASE_FILE, DEFAULT_PORT, packageName, UPGRADE_PACKAGE_PATH } from '@juben/shell'
import type { ShellBridge } from '@juben/shell'
import { infoFile, NEARBY_BACKUPS } from '@juben/shell/backup'
import { buildPackage } from '@juben/shell/upgrade'
import { chromium } from '@playwright/test'
import type { Page } from '@playwright/test'
import { startGithub } from '../../server/test/fake-github.ts'
import type { LocalBridge } from '../src/local/bridge.ts'
import { HOST_DIR, rootVersion } from './bundle.ts'
import { installersOf } from './installers.ts'
import { FIRST_PATCHABLE, makePatch } from './patches.ts'

const [from, readyPackage] = process.argv.slice(2) as [string, string | undefined]
const to = rootVersion()
const isMac = process.platform === 'darwin'
/** 装到正式的位置，用正式的数据文件夹，和用户的电脑上一样。 */
const isReal = process.env.CI === 'true'
assert(
  isMac || isReal,
  'Windows 上只能装到正式的位置，会动到这台电脑上真正在用的 Plume。请推到 package/ 开头的分支，让 GitHub 去试。',
)
const directory = realpathSync(mkdtempSync(join(tmpdir(), 'plume-trial-')))
const key = 'host/apps/server/upgrade-key.pem'
const DEBUG_PORT = 9417
const EVIDENCE = join(import.meta.dirname, '../dist/trial')
const run = (command: string, args: string[]) =>
  execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const powershell = (command: string) => run('powershell', ['-NoProfile', '-NonInteractive', '-Command', command])

const start = Date.now()
const say = (text: string) => console.log(`${((Date.now() - start) / 1000).toFixed(1).padStart(6)} 秒  ${text}`)

/** 一直试到有结果为止。 */
type Found<T> = Exclude<T, null | undefined | false>
async function until<T>(what: string, check: () => T | Promise<T>, seconds = 60): Promise<Found<T>> {
  const deadline = Date.now() + seconds * 1000
  for (let problem: unknown; ;) {
    try {
      const result = await check()
      if (result) return result as Found<T>
    } catch (error) {
      problem = error
    }
    if (Date.now() > deadline) throw new Error(`等了 ${seconds} 秒，还没有${what}`, { cause: problem })
    await wait(300)
  }
}

// 装好的应用

const place = isMac
  ? join(isReal ? '/' : directory, 'Applications/Plume.app')
  : join(process.env.LOCALAPPDATA!, 'Programs/plume')
const executable = join(place, isMac ? 'Contents/MacOS/Plume' : 'Plume.exe')
const resources = join(place, isMac ? 'Contents/Resources' : 'resources')

function install(version: string): void {
  const installer = installersOf(version).find(({ target }) => target === `${process.platform}-${process.arch}`)
  assert(installer, `先用 pnpm package ${version} 打好安装包`)
  if (isMac) {
    const mount = join(directory, 'mount')
    mkdirSync(mount, { recursive: true })
    run('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mount, installer.file])
    run('ditto', [join(mount, 'Plume.app'), place])
    run('hdiutil', ['detach', mount])
  } else {
    run(installer.file, ['/S'])
  }
  assert(existsSync(executable), `没有装到 ${place}`)
  assert.equal(installedVersion(), version)
}

/** 用户在系统里看到的版本。 */
const installedVersion = () =>
  isMac
    ? run('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(place, 'Contents/Info.plist')])
    : powershell(
        `(Get-ItemProperty HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/* | Where DisplayName -like 'Plume*').DisplayVersion`,
      )

/** 最近打开的应用把设置放在哪里。出错时要靠它让应用退出。 */
let lastShellDir: string | null = null

/** 像用户双击那样打开，不当作这个脚本的一部分来运行。 */
function open(shellDir: string | null, ...args: string[]): void {
  lastShellDir = shellDir
  if (isMac) {
    const env = shellDir ? ['--env', `PLUME_SHELL_DIR=${shellDir}`] : []
    run('open', ['-n', '-g', ...env, place, '--args', ...args])
    return
  }
  const env = { ...process.env, ...(shellDir && { PLUME_SHELL_DIR: shellDir }) }
  spawn(executable, args, { detached: true, stdio: 'ignore', env }).unref()
}

/** 打开应用并接管它的窗口。 */
async function use(shellDir: string | null, ...args: string[]): Promise<Page> {
  // 被别的窗口挡住时，Chromium 会停下画面，自动点击就一直等，所以关掉这一条。
  open(shellDir, `--remote-debugging-port=${DEBUG_PORT}`, '--disable-backgrounding-occluded-windows', ...args)
  const debug = `http://127.0.0.1:${DEBUG_PORT}`
  let seen = '应用没有回应'
  // 先等窗口里的页面打开，再接管。
  await until('打开窗口', async () => {
    const targets = (await (await fetch(`${debug}/json`)).json()) as { type: string; url: string }[]
    seen = targets.map(({ type, url }) => `${type} ${url}`).join('；') || '没有页面'
    return targets.some(({ type, url }) => type === 'page' && /^(plume|http):/.test(url))
  }).catch((error: unknown) => {
    throw new Error(`窗口没有打开。应用${isRunning() ? '开着' : '已经退出'}，最后看到：${seen}`, { cause: error })
  })
  const browser = await chromium.connectOverCDP(debug, { isLocal: true })
  const page = browser.contexts()[0]?.pages()[0]
  assert(page, `接管不了窗口，应用里有：${seen}`)
  return page
}

/** 开着的应用有没有露出窗口。更新以后它自己打开，那时没有接管它，只能问系统。 */
function hasWindow(): boolean {
  if (!isMac) return powershell('(Get-Process Plume).MainWindowHandle | Where { $_ -ne 0 }') !== ''
  const pid = commandsWith(executable).split('\n')[0]
  if (!pid) return false
  const script = `
    ObjC.import('CoreGraphics')
    const windows = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)))
    windows.some((one) => one.kCGWindowOwnerPID === ${pid} && one.kCGWindowBounds.Height > 400)`
  return run('osascript', ['-l', 'JavaScript', '-e', script]) === 'true'
}
/** 命令里带着这段文字的进程。一个都没有时 pgrep 会当作出错。 */
function commandsWith(text: string): string {
  try {
    return run('pgrep', ['-f', text])
  } catch {
    return ''
  }
}
const isRunning = () =>
  isMac
    ? commandsWith(executable) !== ''
    : powershell('@(Get-Process Plume -ErrorAction SilentlyContinue).Count') !== '0'

/** 和安装、卸载程序用的是同一个办法。 */
function quit(shellDir: string | null): void {
  const env = { ...process.env, ...(shellDir && { PLUME_SHELL_DIR: shellDir }) }
  execFileSync(executable, ['--quit'], { env, stdio: 'ignore' })
}

/** 开着的时候直接卸载。 */
async function uninstall(shellDir: string | null): Promise<void> {
  if (isMac) {
    quit(shellDir)
    rmSync(place, { recursive: true })
  } else {
    run(join(place, 'Uninstall Plume.exe'), ['/S'])
  }
  await until('卸载干净', () => !existsSync(executable) && !isRunning())
}

/** 系统里登记的开机启动。没有登记，或者登记的是别处的应用，就是空的。 */
function loginItem(): string {
  if (!isMac) {
    return powershell(`(Get-ItemProperty HKCU:/Software/Microsoft/Windows/CurrentVersion/Run).'app.plume.desktop'`)
  }
  return loginItemsOnMac().find((one) => one.includes(`URL: file://${place}/`) && one.includes('[enabled')) ?? ''
}
const loginItemsOnMac = () =>
  run('sudo', ['-n', 'sfltool', 'dumpbtm'])
    .split(/\n(?=\s*#\d+:)/)
    .filter((one) => one.includes('app.plume.desktop'))
const health = (port: number) =>
  fetch(`http://127.0.0.1:${port}/health`).then((reply) => reply.json() as Promise<{ version: string; hostId: string }>)

// 更新包

const trialKeys = generateKeyPairSync('ed25519')
const trialPublicKey = trialKeys.publicKey.export({ type: 'spki', format: 'pem' })

/** 用临时的钥匙做一个更新包。外壳的标识和装着的不一样，成员那边才会出现「更新这台电脑」。 */
async function makePackage(version: string): Promise<string> {
  const file = join(directory, packageName(version))
  const installers = installersOf(version).map((one) => ({ ...one, shell: 'trial' }))
  await buildPackage(version, installers, trialKeys.privateKey, file)
  return file
}

/** 写了更新包就复制过来用。应用直接去读桌面上的文件，系统会弹出来问；真人自己选文件时不会问。 */
async function upgradePackage(version: string): Promise<string> {
  if (!readyPackage) return makePackage(version)
  const file = join(directory, packageName(version))
  cpSync(join(dirname(readyPackage), packageName(version)), file)
  return file
}

/** 假的 GitHub，和让应用去那里取新版的启动参数。装好的应用不认别的办法。 */
async function fakeGithub() {
  const github = await startGithub()
  const [certificate, secret] = [join(directory, 'github.crt'), join(directory, 'github.key')]
  const subject = ['-subj', '/CN=github.com', '-days', '2']
  run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', ...subject, '-keyout', secret, '-out', certificate])
  const keys = { cert: readFileSync(certificate), key: readFileSync(secret) }
  const server = createServer(keys, (socket) => {
    const real = connect(Number(new URL(github.url).port), '127.0.0.1')
    for (const one of [socket, real]) one.on('error', () => [socket, real].forEach((end) => end.destroy()))
    socket.pipe(real).pipe(socket)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  const args = [`--host-resolver-rules=MAP github.com:443 127.0.0.1:${port}`, '--ignore-certificate-errors']
  return { github, args: [...args, '--no-proxy-server'] }
}

/**
 * 不管成没成功，都收拾干净。更新到一半出错时，新版可能正要重新打开。
 * 等它开好、退干净再删文件，不然它刚打开文件就没了，会崩溃，还会在屏幕上弹出问题报告。
 */
async function cleanUp(): Promise<void> {
  const isBusy = () => (isMac ? commandsWith(directory) !== '' : isRunning())
  await until('退干净', () => {
    if (isRunning()) quit(lastShellDir)
    return !isBusy()
  }).catch((error: unknown) => console.error(error))
  if (existsSync(executable)) await uninstall(lastShellDir).catch((error: unknown) => console.error(error))
  if (isMac && isBusy()) return console.error(`还有程序在用，没有删：${directory}`)
  rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
}

/** 没通过时留下线索：还开着哪些程序、屏幕上是什么、应用自己的日志。 */
async function leaveEvidence(): Promise<void> {
  mkdirSync(EVIDENCE, { recursive: true })
  const targets = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`).then((reply) => reply.text(), String)
  console.error(`窗口里的页面：${targets}`)
  if (isMac) {
    console.error(
      run('ps', ['-axo', 'pid,ppid,lstart,command'])
        .split('\n')
        .filter((line) => line.includes(executable))
        .join('\n'),
    )
  } else {
    console.error(
      powershell(`
        Get-CimInstance Win32_Process | Where { $_.Name -match 'Plume|cmd' } |
          Format-List ProcessId, ParentProcessId, CreationDate, CommandLine | Out-String -Width 400
        Get-NetTCPConnection -LocalPort ${DEBUG_PORT} -ErrorAction SilentlyContinue |
          Format-Table LocalAddress, State, OwningProcess, RemotePort | Out-String
        Add-Type -AssemblyName System.Windows.Forms, System.Drawing
        $size = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Size
        $image = New-Object System.Drawing.Bitmap $size.Width, $size.Height
        [System.Drawing.Graphics]::FromImage($image).CopyFromScreen(0, 0, 0, 0, $size)
        $image.Save('${join(EVIDENCE, 'screen.png')}')`),
    )
  }
  // 在自己的电脑上不截屏，会截到别的内容。
  if (isMac && isReal) {
    run('screencapture', ['-x', join(EVIDENCE, 'screen.png')])
    console.error(loginItemsOnMac().join('\n'))
  }
  const settings = isMac ? join(homedir(), 'Library/Application Support') : process.env.APPDATA!
  const places = [
    join(directory, '主机的 设置'),
    join(directory, '同事的 设置'),
    ...(isReal ? [join(settings, 'Plume')] : []),
  ]
  for (const place of places) {
    for (const name of ['settings.json', 'logs/plume.log']) {
      const file = join(place, name)
      if (existsSync(file)) console.error(`${file}\n${readFileSync(file, 'utf8').slice(-4000)}\n`)
    }
  }
}

/** 当主机：装旧版、写剧本、从 GitHub 更新、重新打开、备份、卸载。 */
async function tryHost(): Promise<void> {
  const shellDir = isReal ? null : join(directory, '主机的 设置')
  const dataDir = isReal ? join(homedir(), 'plume') : join(directory, '剧本 数据')
  const port = isReal ? DEFAULT_PORT : 5297
  if (shellDir) {
    mkdirSync(shellDir)
    writeFileSync(join(shellDir, 'settings.json'), JSON.stringify({ port }))
  }
  install(from)
  if (!readyPackage) writeFileSync(join(resources, key), trialPublicKey)
  say(`装好了 ${from}`)

  const { github, args } = await fakeGithub()
  let page = await use(shellDir, ...args)
  await page.getByText('这台电脑怎么用？').waitFor()
  await page.evaluate((path) => (window as unknown as { local: LocalBridge }).local.becomeHost(path), dataDir)
  await page.getByLabel('团队名').fill('青禾')
  await page.getByLabel('你的名字').fill('老张')
  await page.getByRole('button', { name: '开始使用' }).click()
  await page.getByRole('heading', { name: '项目' }).waitFor()
  const before = await health(port)
  assert.equal(before.version, from)
  say('当上了主机')

  if (isReal) {
    assert.equal(loginItem(), '', '用户没有打开过，就登记了开机启动')
    await page.goto(`http://127.0.0.1:${port}/settings/preferences`)
    const toggle = page.getByRole('switch', { name: '开机启动' })
    await toggle.click()
    await until('打开开机启动', () => toggle.isChecked())
    assert.match(loginItem(), isMac ? /./ : /Plume\.exe"? --hidden$/)
    say('打开了开机启动')
  }

  const scriptId = await page.evaluate(async () => {
    const post = async (path: string, body: unknown) => {
      const headers = { 'content-type': 'application/json' }
      const reply = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) })
      return ((await reply.json()) as { id: string }).id
    }
    const projectId = await post('/api/projects', { name: '线上出游' })
    const markdown = '# 出游\n\n## A · 第1格\n\n### 1\n\n画面：柜门开了一条缝\n'
    return post('/api/scripts', { projectId, title: '出游', markdown })
  })
  const [old, next] = [await upgradePackage(from), await upgradePackage(to)]
  const patch = await makePatch(directory, to, from)
  github.publish(to, readFileSync(next), ['试装时写的说明。'], patch ? { [from]: readFileSync(patch.file) } : {})
  await page.goto(`http://127.0.0.1:${port}/settings/preferences#updates`)
  // 平时的主机是更新来的，那一版的更新包还留着。
  await page.getByText('自己放更新包').click()
  await page.getByLabel('更新包', { exact: true }).setInputFiles(old)
  await page.getByText('更新包放好了').waitFor()
  await page.getByRole('button', { name: '重新检查' }).click()
  await page.getByText(`有新版 ${to}`).waitFor()
  say('从 GitHub 看到了新版')

  // 刚打完字就点更新。
  await page.goto(`http://127.0.0.1:${port}/scripts/${scriptId}`)
  await page.getByText('柜门开了一条缝').click()
  await page.keyboard.press('End')
  await page.keyboard.type('，更新前最后写的')
  await page.getByRole('button', { name: `更新到 ${to}` }).click()
  await page.getByRole('dialog').getByRole('button', { name: '更新' }).click()
  const clicked = Date.now()
  const failure = page.getByText('没有更新成')
  const after = await until(
    '换成新版',
    async () => {
      if (!page.isClosed() && (await failure.count())) return { reason: await failure.first().innerText() }
      const now = await health(port)
      return now.version === to && { ...now, reason: null }
    },
    180,
  )
  if (after.reason !== null) throw new Error(after.reason)
  const seconds = ((Date.now() - clicked) / 1000).toFixed(1)
  assert.equal(after.hostId, before.hostId)
  assert.equal(installedVersion(), to)
  // 不写更新包时，旧版的代码和新版一样。
  const isSmall = patch !== null && (!readyPackage || compareVersions(from, FIRST_PATCHABLE) >= 0)
  assert.deepEqual([github.patchStarts.length > 0, github.starts.length > 0], [isSmall, !isSmall])
  const got = isSmall ? `只下了变化的 ${(patch.size / 1e6).toFixed(1)} MB` : '下了整个'
  say(`更新到了 ${to}，${got}，从点下去到下好、换好 ${seconds} 秒`)
  await until('自己重新露出窗口', hasWindow)
  if (isReal) assert.notEqual(loginItem(), '')
  if (isMac) run('codesign', ['--verify', '--deep', '--strict', place])

  quit(shellDir)
  await assert.rejects(health(port))
  assert(!isRunning())
  page = await use(shellDir)
  await page.getByText('线上出游').first().waitFor()
  await page.goto(`http://127.0.0.1:${port}/scripts/${scriptId}`)
  await page.getByText('柜门开了一条缝，更新前最后写的').waitFor()
  assert.equal(await page.evaluate(() => (window as unknown as { plume: ShellBridge }).plume.version), to)
  say('退出再打开，剧本一字不少')

  await page.evaluate(() => fetch('/api/host/backup', { method: 'POST' }))
  const isBackup = (name: string) => name.endsWith(infoFile(''))
  await until('做成备份', () => readdirSync(join(dataDir, NEARBY_BACKUPS)).some(isBackup))
  say('备份做成了')

  await uninstall(shellDir)
  assert(existsSync(join(dataDir, DATABASE_FILE)))
  if (!isMac) assert.equal(loginItem(), '')
  say('开着的时候卸载，应用删干净了，剧本还在')
}

/** 用应用加入别人的主机：主机先换成了新版，这台电脑上的应用还是旧的。 */
async function tryMember(): Promise<void> {
  const port = 5298
  const host = join(directory, 'host')
  cpSync(HOST_DIR, host, { recursive: true })
  writeFileSync(join(directory, key), trialPublicKey)
  const args = ['--data', join(directory, '别的主机'), '--port', String(port), '--owner-key', 'trial']
  const child = spawn(process.execPath, [join(host, 'apps/server/src/main.mjs'), ...args], { stdio: 'ignore' })
  try {
    await until('打开另一台主机', () => health(port))
    const url = `http://127.0.0.1:${port}`
    let cookie = ''
    const send = async (path: string, init: RequestInit) => {
      const headers = { ...(init.headers as Record<string, string>), origin: url, cookie }
      const reply = await fetch(url + path, { ...init, headers })
      cookie ||= reply.headers.get('set-cookie')?.split(';')[0] ?? ''
      return reply
    }
    const call = createClient(send)
    const setup = { teamName: '青禾', name: '老张' }
    await call(api.owner, { body: { key: 'trial', deviceName: '主机', setup } })
    const { links } = await call(api.createMember, { body: { name: '小林', role: 'editor' } })
    const upload = await send(UPGRADE_PACKAGE_PATH, { method: 'POST', body: await openAsBlob(await makePackage(to)) })
    assert(upload.ok, await upload.text())

    const shellDir = join(directory, '同事的 设置')
    install(from)
    writeFileSync(join(resources, key), trialPublicKey)
    let page = await use(shellDir)
    await page.getByRole('button', { name: '加入已有的主机' }).click()
    await page.getByLabel('邀请链接').fill(`${url}/join#${links[0]!.split('#')[1]}`)
    await page.getByRole('button', { name: '加入', exact: true }).click()
    await page.getByRole('heading', { name: '加入「青禾」' }).waitFor()
    await page.getByRole('button', { name: '加入' }).click()
    await page.getByRole('button', { name: '更新这台电脑' }).click()
    say(`${from} 的应用加入了 ${to} 的主机，出现了「更新这台电脑」`)
    const clicked = Date.now()
    await page.getByRole('dialog').getByRole('button', { name: '更新' }).click()
    await until('换成新版', () => installedVersion() === to, 180)
    await until('自己重新露出窗口', hasWindow)
    say(`更新到了 ${to}，从点下去到重新打开 ${((Date.now() - clicked) / 1000).toFixed(1)} 秒`)

    quit(shellDir)
    page = await use(shellDir)
    await page.getByRole('button', { name: /小林/ }).waitFor()
    await wait(1000)
    assert.equal(await page.getByRole('button', { name: '更新这台电脑' }).count(), 0)
    say('退出再打开，不用重新加入，也不再提示更新')
    await uninstall(shellDir)
  } finally {
    child.kill()
  }
}

try {
  await tryHost()
  await tryMember()
  say('全部通过')
} catch (error) {
  console.error(error)
  process.exitCode = 1
  await leaveEvidence()
} finally {
  await cleanUp()
}
process.exit()
