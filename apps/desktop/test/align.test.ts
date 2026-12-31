import { mkdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { afterSign, FILLER } from '../scripts/align.ts'

const out = mkdtempSync(join(tmpdir(), 'plume-align-'))
afterAll(() => rmSync(out, { recursive: true, force: true }))
const [BLOCK, GROUP] = [4096, 256]

/** 打包到一半的应用，我们自己的部分有这些大小的文件。返回垫了几个小块。 */
async function fill(name: string, sizes: number[], platform = 'darwin'): Promise<number> {
  const outDir = join(out, name)
  const contents = join(outDir, 'mac/Plume.app/Contents')
  mkdirSync(join(contents, 'Resources/host'), { recursive: true })
  mkdirSync(join(contents, 'Frameworks'))
  sizes.forEach((size, i) => writeFileSync(join(contents, `Resources/host/${i}`), Buffer.alloc(size)))
  symlinkSync('0', join(contents, 'Resources/link'))
  // Electron 自己有多大都不要紧，它排在后面。
  writeFileSync(join(contents, 'Frameworks/Electron'), Buffer.alloc(5 * BLOCK + 1))
  const appInfo = { productFilename: 'Plume' }
  await afterSign({ outDir, appOutDir: join(outDir, 'mac'), packager: { appInfo }, electronPlatformName: platform })
  const { size } = statSync(join(outDir, FILLER))
  expect(size % BLOCK).toBe(0)
  return size / BLOCK
}

it('垫上以后，Electron 前面总是整组整组的，它压缩出来就不变', async () => {
  for (const [name, sizes] of Object.entries({
    small: [1, 0, BLOCK, BLOCK + 1],
    large: [1_000_000, 300, 77_777],
    exact: [(GROUP - 1) * BLOCK],
  })) {
    // 每个文件占整数个小块，空的不占，链接占一个。
    const own = sizes.reduce((sum, size) => sum + Math.ceil(size / BLOCK), 1)
    const filled = await fill(name, sizes)
    expect((own + filled) % GROUP, name).toBe(0)
    expect(filled, name).toBeLessThan(GROUP)
  }
})

it('Windows 的安装包没有这个问题，不垫', async () => {
  await expect(fill('windows', [1], 'win32')).rejects.toThrow('ENOENT')
})
