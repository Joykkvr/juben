import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { compareVersions, packageName, patchName } from '@juben/shell'
import { applyPatch, buildPatch } from '@juben/shell/patch'

/** 从这一版起，主机才会只下变化的部分。 */
export const FIRST_PATCHABLE = '0.5.3'
/** 给最近的几版做。更早的不多，直接下整个。 */
const COUNT = 3

/** 发布 version 时，给哪几版做小更新包。names 是现有的文件名。 */
export const basesOf = (version: string, names: string[]): string[] =>
  names
    .map((name) => name.replace(/^Plume-|\.upgrade$/g, ''))
    .filter((base) => names.includes(packageName(base)))
    .filter((base) => compareVersions(base, FIRST_PATCHABLE) >= 0 && compareVersions(base, version) < 0)
    .toSorted((a, b) => compareVersions(b, a))
    .slice(0, COUNT)

export const digestOf = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')

export interface Patch {
  from: string
  size: number
  file: string
}

/** 用 directory 里的两个更新包，做从 from 更新到 version 的小更新包。变化太多，不如下整个时是 null。 */
export async function makePatch(directory: string, version: string, from: string): Promise<Patch | null> {
  const [old, next] = [join(directory, packageName(from)), join(directory, packageName(version))]
  const file = join(directory, patchName(version, from))
  const size = await buildPatch(old, next, file)
  if (size > statSync(next).size / 2) {
    rmSync(file)
    return null
  }
  // 当场拼一遍，和完整的一样才算做好。
  const whole = `${file}.whole`
  await applyPatch(old, file, whole, statSync(next).size)
  assert.equal(digestOf(whole), digestOf(next), `从 ${from} 拼出来的不对`)
  rmSync(whole)
  return { from, size, file }
}
