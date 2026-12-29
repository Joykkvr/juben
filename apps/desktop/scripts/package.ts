/**
 * 打出这台电脑的安装包，放进 dist/installers：
 *
 *   pnpm package [版本号]
 *
 * 不写版本号就用根目录 package.json 里的。Mac 和 Windows 的安装包各在自己的系统上打。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { targetOf } from '@juben/shell'
import { APP_DIR, bundle, rootVersion } from './bundle.ts'
import { describe, INSTALLERS } from './installers.ts'

const version = process.argv[2] ?? rootVersion()
const file = join(INSTALLERS, `Plume-${version}-${process.platform === 'darwin' ? 'mac-arm64.dmg' : 'win-x64.exe'}`)

await bundle(version)
execFileSync('pnpm exec electron-builder --publish never', {
  cwd: join(APP_DIR, '../..'),
  stdio: 'inherit',
  shell: true,
})
if (!existsSync(file)) throw new Error(`没有打出安装包：${file}`)
const { shell } = JSON.parse(readFileSync(join(APP_DIR, 'package.json'), 'utf8')) as { shell: string }
writeFileSync(describe(file), JSON.stringify({ version, target: targetOf(process), shell }))
console.log(file)
