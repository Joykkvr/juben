/**
 * 把一版的安装包合成一个更新包，签上名，也放进 dist/installers：
 *
 *   pnpm package:upgrade 0.3.1
 *
 * Windows 的安装包在别处打，先连同旁边的 .json 一起放进 dist/installers。
 */
import { join } from 'node:path'
import { buildPackage } from '@juben/shell/upgrade'
import { INSTALLERS, installersOf } from './installers.ts'
import { readPrivateKey } from './key.ts'

const version = process.argv[2]
if (!version) throw new Error('请写上版本号，比如 pnpm package:upgrade 0.3.1')
const installers = installersOf(version)
if (installers.length === 0) throw new Error(`${INSTALLERS} 里没有 ${version} 的安装包`)
const file = join(INSTALLERS, `Plume-${version}.upgrade`)
await buildPackage(version, installers, readPrivateKey(), file)
console.log(`${file}\n里面有：${installers.map(({ target }) => target).join('、')}`)
