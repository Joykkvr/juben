/**
 * 打出这台电脑的安装包，放进 dist/installers：
 *
 *   pnpm package [版本号]
 *
 * 不写版本号就用根目录 package.json 里的。Mac 和 Windows 的安装包各在自己的系统上打。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { targetOf } from '@juben/shell'
import { APP_DIR, bundle, rootVersion } from './bundle.ts'
import { describe, INSTALLERS } from './installers.ts'

const version = process.argv[2] ?? rootVersion()
const name = `Plume-${version}-${process.platform === 'darwin' ? 'mac-arm64.dmg' : 'win-x64.exe'}`
const file = join(INSTALLERS, name)
// 打包途中会有一份没装进安装包的应用。放在一边，用完就删，免得有人打开的是它。
const packing = join(APP_DIR, '../packing')

rmSync(packing, { recursive: true, force: true })
await bundle(version)
execFileSync('pnpm exec electron-builder --publish never', {
  cwd: join(APP_DIR, '../..'),
  stdio: 'inherit',
  shell: true,
})
mkdirSync(INSTALLERS, { recursive: true })
renameSync(join(packing, name), file)
// 刚打好的文件，Windows 的杀毒软件可能正在看，删不掉就多试几次。
rmSync(packing, { recursive: true, maxRetries: 20, retryDelay: 300 })
const { shell } = JSON.parse(readFileSync(join(APP_DIR, 'package.json'), 'utf8')) as { shell: string }
writeFileSync(describe(file), JSON.stringify({ version, target: targetOf(process), shell }))
console.log(file)
