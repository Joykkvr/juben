/**
 * 把外壳和主机的代码各打成一份，放进 dist。本机试用、测试和出安装包都用它们。
 *
 *   dist/app    外壳，打进应用
 *   dist/host   主机：代码合成一个文件，做备份的线程另外一个，旁边是数据库组件、迁移文件和页面。
 *               相对位置和仓库里一样，见主机的 files.ts
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { targetOf } from '@juben/shell'
import { rolldown } from 'rolldown'

const desktop = join(import.meta.dirname, '..')
const root = join(desktop, '../..')
export const APP_DIR = join(desktop, 'dist/app')
export const HOST_DIR = join(desktop, 'dist/host')
const HOST_SOURCE = join(HOST_DIR, 'apps/server/src')

const readJson = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T
const writeJson = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2))
const versionOf = (directory: string) => readJson<{ version: string }>(join(directory, 'package.json')).version
export const rootVersion = () => versionOf(root)

/** 只在打包时用到、但是会影响装出来的应用的。 */
const PACKAGING = ['electron-builder.yml', 'scripts/installer.nsh', 'icons/app.icns', 'icons/app.ico']

/** 外壳的标识：代码、界面、Electron 或打包设置变了才变，和版本号无关。成员的应用靠它知道自己要不要更新。 */
function identify(): string {
  const hash = createHash('sha256').update(`${targetOf(process)} ${versionOf(join(desktop, 'node_modules/electron'))}`)
  for (const name of PACKAGING) hash.update(readFileSync(join(desktop, name)))
  const files = globSync('**/*', { cwd: APP_DIR, withFileTypes: true }).filter((entry) => entry.isFile())
  for (const file of files.map(({ parentPath, name }) => join(parentPath, name)).sort()) {
    hash.update(file.slice(APP_DIR.length)).update(readFileSync(file))
  }
  return hash.digest('hex').slice(0, 12)
}

async function bundleShell(version: string): Promise<void> {
  mkdirSync(join(APP_DIR, 'local'), { recursive: true })
  const external = ['electron']
  const main = await rolldown({ input: join(desktop, 'src/main.ts'), platform: 'node', external })
  await main.write({ file: join(APP_DIR, 'main.mjs'), format: 'esm', codeSplitting: false })
  // 开着沙箱时，这两个只能是普通脚本。
  const preload = await rolldown({ input: join(desktop, 'src/preload.ts'), platform: 'node', external })
  await preload.write({ file: join(APP_DIR, 'preload.cjs'), format: 'cjs' })
  const page = await rolldown({ input: join(desktop, 'src/local/page.ts'), platform: 'browser' })
  await page.write({ file: join(APP_DIR, 'local/page.js'), format: 'iife' })

  for (const name of ['index.html', 'local.css']) cpSync(join(desktop, 'src/local', name), join(APP_DIR, 'local', name))
  cpSync(join(root, 'apps/web/src/styles/tokens.css'), join(APP_DIR, 'local/tokens.css'))
  cpSync(join(desktop, 'icons/plume.svg'), join(APP_DIR, 'local/icon.svg'))
  mkdirSync(join(APP_DIR, 'icons'))
  for (const name of ['trayTemplate.png', 'trayTemplate@2x.png', 'app.ico']) {
    cpSync(join(desktop, 'icons', name), join(APP_DIR, 'icons', name))
  }
  const shell = identify()
  writeJson(join(APP_DIR, 'package.json'), { name: 'plume', productName: 'Plume', version, main: 'main.mjs', shell })
}

async function bundleHost(version: string): Promise<void> {
  mkdirSync(HOST_SOURCE, { recursive: true })
  await Promise.all([bundleNode('main.ts', 'main.mjs'), bundleNode('backup/worker.ts', 'backup-worker.mjs')])

  for (const path of ['apps/server/prisma/migrations', 'apps/server/upgrade-key.pem', 'apps/web/dist']) {
    cpSync(join(root, path), join(HOST_DIR, path), { recursive: true })
  }
  writeJson(join(HOST_DIR, 'package.json'), { version, type: 'module' })
}

/** 把主机的一个入口打成一个文件。 */
async function bundleNode(entry: string, name: string): Promise<void> {
  const bundle = await rolldown({
    input: join(root, 'apps/server/src', entry),
    platform: 'node',
    // 在应用里运行时由 Electron 给。
    external: ['electron'],
    // 数据库组件自带各个系统编译好的文件，平时在运行时挑。打包时直接指定这台电脑的，文件复制到旁边。
    resolve: { alias: { 'better-sqlite3': `better-sqlite3/${targetOf(process)}` } },
    plugins: [
      {
        name: 'native',
        resolveId(id, importer) {
          if (!id.endsWith('.node')) return null
          cpSync(join(dirname(importer!), id), join(HOST_SOURCE, basename(id)))
          return { id: `./${basename(id)}`, external: true }
        },
      },
    ],
  })
  await bundle.write({ file: join(HOST_SOURCE, name), format: 'esm', codeSplitting: false })
}

export async function bundle(version = rootVersion()): Promise<void> {
  for (const directory of [APP_DIR, HOST_DIR]) rmSync(directory, { recursive: true, force: true })
  const env = { ...process.env, APP_VERSION: version }
  execFileSync('pnpm build', { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'], shell: true })
  await Promise.all([bundleShell(version), bundleHost(version)])
}

if (import.meta.main) await bundle()
