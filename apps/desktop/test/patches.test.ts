import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { packageName, patchName } from '@juben/shell'
import { applyPatch } from '@juben/shell/patch'
import { afterAll, expect, it } from 'vitest'
import { basesOf, makePatch } from '../scripts/patches.ts'

const directory = mkdtempSync(join(tmpdir(), 'plume-patches-'))
afterAll(() => rmSync(directory, { recursive: true, force: true }))
const at = (name: string) => join(directory, name)

it('给最近的三版做小更新包，新的在前；0.5.3 之前的主机不会用，不做', () => {
  const names = ['0.5.10', '0.5.2', '0.5.3', '0.5.9', '0.6.0', '0.6.1', '0.7.0'].map(packageName)
  const others = ['Plume-0.5.9-mac-arm64.dmg', 'Plume-0.6.0-from-0.5.10.patch', 'latest.json']
  expect(basesOf('0.6.1', [...names, ...others])).toEqual(['0.6.0', '0.5.10', '0.5.9'])
  expect(basesOf('0.5.9', names)).toEqual(['0.5.3'])
  expect(basesOf('0.5.3', names)).toEqual([])
})

it('做好的小更新包拼得出完整的；变化太多，还不如下整个的，就不做', async () => {
  const content = randomBytes(500_000)
  const next = Buffer.concat([content, randomBytes(1_000)])
  writeFileSync(at(packageName('0.6.0')), content)
  writeFileSync(at(packageName('0.5.9')), randomBytes(500_000))
  writeFileSync(at(packageName('0.6.1')), next)
  const patch = await makePatch(directory, '0.6.1', '0.6.0')
  expect(patch).toEqual({ from: '0.6.0', size: expect.any(Number), file: at(patchName('0.6.1', '0.6.0')) })
  expect(patch!.size).toBeLessThan(1_200)
  expect(readFileSync(patch!.file)).toHaveLength(patch!.size)
  await applyPatch(at(packageName('0.6.0')), patch!.file, at('whole'), next.length)
  expect(readFileSync(at('whole')).equals(next)).toBe(true)

  expect(await makePatch(directory, '0.6.1', '0.5.9')).toBeNull()
  expect(existsSync(at(patchName('0.6.1', '0.5.9')))).toBe(false)
})
