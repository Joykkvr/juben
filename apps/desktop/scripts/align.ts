import { lstatSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Mac 安装盘最前面垫的文件，点开头的，用户看不见。electron-builder.yml 里把它排在应用前面。 */
export const FILLER = '.align'
/** 安装盘里每个文件都占整数个小块，压缩时每 256 个小块（1 MB）一组。 */
const [BLOCK, GROUP] = [4096, 256]

/**
 * 打 Mac 安装盘之前，算好最前面要垫多少。
 *
 * 安装盘里我们自己的文件排在 Electron 前面，多占或少占一个小块，后面两百多 MB 就都挪了位，分组也跟着变，
 * 压缩出来全不一样，更新时就要整个重新下载。把前面凑成整组，后面压缩出来就和上一版一样。
 */
export function afterSign(context: {
  outDir: string
  appOutDir: string
  packager: { appInfo: { productFilename: string } }
  electronPlatformName: string
}): Promise<void> {
  if (context.electronPlatformName === 'darwin') {
    const contents = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app/Contents`)
    const own = readdirSync(contents).filter((name) => name !== 'Frameworks')
    const blocks = own.reduce((sum, name) => sum + blocksOf(join(contents, name)), 0)
    // 不能全是零：压缩时会跳过一片零，从后面重新开始分组，就白垫了。
    writeFileSync(join(context.outDir, FILLER), Buffer.alloc(((GROUP - (blocks % GROUP)) % GROUP) * BLOCK, 'Plume'))
  }
  return Promise.resolve()
}

/** 一个文件，或者一个文件夹里所有的文件，一共占几个小块。 */
function blocksOf(path: string): number {
  const one = lstatSync(path)
  if (one.isDirectory()) return readdirSync(path).reduce((sum, name) => sum + blocksOf(join(path, name)), 0)
  return Math.ceil(one.size / BLOCK)
}
