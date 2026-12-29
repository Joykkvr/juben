/** 改了 icons 里的 svg 以后运行一次，生成 Mac 和 Windows 要的图标文件，和 svg 一起提交。只能在 Mac 上运行。 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const icons = join(import.meta.dirname, '../icons')
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()

async function png(name: string, size: number): Promise<Buffer> {
  await page.setViewportSize({ width: size, height: size })
  const svg = readFileSync(join(icons, name), 'utf8')
  await page.setContent(`<style>body { margin: 0 } svg { display: block; width: ${size}px }</style>${svg}`)
  return page.screenshot({ omitBackground: true })
}

/** ico 就是一张目录，后面接着几张大小不同的 png。 */
async function ico(name: string, sizes: number[]): Promise<Buffer> {
  const images: Buffer[] = []
  for (const size of sizes) images.push(await png(name, size))
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(sizes.length, 4)
  let offset = head.length
  sizes.forEach((size, index) => {
    const at = 6 + 16 * index
    // 一个字节放不下 256，按规定写 0。
    head.writeUInt8(size % 256, at)
    head.writeUInt8(size % 256, at + 1)
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(images[index]!.length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += images[index]!.length
  })
  return Buffer.concat([head, ...images])
}

writeFileSync(join(icons, 'app.ico'), await ico('plume.svg', [16, 20, 24, 32, 40, 48, 64, 128, 256]))

const iconset = join(mkdtempSync(join(tmpdir(), 'plume-icons-')), 'app.iconset')
execFileSync('mkdir', [iconset])
for (const size of [16, 32, 128, 256, 512]) {
  writeFileSync(join(iconset, `icon_${size}x${size}.png`), await png('plume-mac.svg', size))
  writeFileSync(join(iconset, `icon_${size}x${size}@2x.png`), await png('plume-mac.svg', size * 2))
}
execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(icons, 'app.icns')])
rmSync(join(iconset, '..'), { recursive: true })

// Mac 菜单栏的图标只有形状，颜色由系统决定，文件名要以 Template 结尾。
writeFileSync(join(icons, 'trayTemplate.png'), await png('plume-mark.svg', 18))
writeFileSync(join(icons, 'trayTemplate@2x.png'), await png('plume-mark.svg', 36))
await browser.close()
