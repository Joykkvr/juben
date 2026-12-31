import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { applyPatch, buildPatch } from '../src/patch.ts'
import { BadPackageError } from '../src/upgrade.ts'

const directory = mkdtempSync(join(tmpdir(), 'plume-patch-'))
afterAll(() => rmSync(directory, { recursive: true, force: true }))
const at = (name: string) => join(directory, name)

/** 做一个小更新包，再拿它和旧的拼出新的。返回小更新包有多大。 */
async function roundTrip(before: Uint8Array, after: Uint8Array): Promise<number> {
  writeFileSync(at('before'), before)
  writeFileSync(at('after'), after)
  const size = await buildPatch(at('before'), at('after'), at('patch'))
  expect(size).toBe(readFileSync(at('patch')).length)
  await applyPatch(at('before'), at('patch'), at('out'), after.length)
  expect(readFileSync(at('out')).equals(after)).toBe(true)
  return size
}

const old = randomBytes(500_000)
const extra = randomBytes(3_000)

it('只装着变化的部分，和旧的拼起来，和新的一个字节都不差', async () => {
  const changed = Buffer.from(old)
  changed[250_000]! ^= 1
  const cases: [string, Buffer, number][] = [
    ['一样的', old, 0],
    ['改了一个字节', changed, 1],
    ['中间多了一段', Buffer.concat([old.subarray(0, 123_457), extra, old.subarray(123_457)]), 3_000],
    ['少了一段', Buffer.concat([old.subarray(0, 100_001), old.subarray(200_002)]), 0],
    ['两段换了位置', Buffer.concat([old.subarray(300_000), old.subarray(0, 300_000)]), 0],
    ['开头和末尾都多了', Buffer.concat([extra, old, extra]), 6_000],
    ['同一段用了两次', Buffer.concat([old, old]), 0],
  ]
  for (const [what, after, fresh] of cases) {
    // 除了新的内容，只有几十个字节的说明。
    const size = await roundTrip(old, after)
    expect(size, what).toBeGreaterThanOrEqual(fresh)
    expect(size, what).toBeLessThan(fresh + 200)
  }
})

it('完全不一样、特别短、空的、到处都是零，也拼得对', async () => {
  const zeros = Buffer.alloc(100_000)
  for (const [before, after] of [
    [old, randomBytes(100_000)],
    [Buffer.alloc(0), extra],
    [old, Buffer.alloc(0)],
    [Buffer.from('短'), Buffer.from('也短')],
    [old, old.subarray(0, 10)],
    [zeros, Buffer.alloc(100_001)],
    [Buffer.concat([zeros, old]), Buffer.concat([old, zeros, extra])],
  ] as const) {
    await roundTrip(before, after)
  }
})

it('随便怎么改都拼得对', async () => {
  const pick = (limit: number) => Math.floor(Math.random() * limit)
  for (let round = 0; round < 150; round++) {
    const before = Buffer.concat([
      randomBytes(pick(20_000)),
      Buffer.alloc(pick(5_000), pick(3)),
      randomBytes(pick(20_000)),
    ])
    let after = before
    for (let i = pick(6); i >= 0; i--) {
      const [start, end] = [pick(after.length + 1), pick(after.length + 1)].toSorted((a, b) => a - b) as [
        number,
        number,
      ]
      const middle = [randomBytes(pick(3_000)), after.subarray(start, end), Buffer.alloc(0), before.subarray(start)][
        pick(4)
      ]!
      after = Buffer.concat([after.subarray(0, start), middle, after.subarray(pick(2) ? start : end)])
    }
    await roundTrip(before, after)
  }
})

it('小更新包坏了、和旧的对不上，都说出来，不会乱读', async () => {
  await roundTrip(old, Buffer.concat([old.subarray(0, 100_000), extra, old.subarray(100_000)]))
  const good = readFileSync(at('patch'))
  const size = old.length + extra.length
  /** 步骤换成这样，后面跟着这些新内容。 */
  const withSteps = (steps: unknown, fresh = extra) => {
    const text = Buffer.from(typeof steps === 'string' ? steps : JSON.stringify(steps))
    const head = Buffer.from(good.subarray(0, 12))
    head.writeUInt32LE(text.length, 8)
    return Buffer.concat([head, text, fresh])
  }
  const cases: [string, Buffer][] = [
    ['不是小更新包', randomBytes(5_000)],
    ['空的', Buffer.alloc(0)],
    ['少了最后一个字节', good.subarray(0, -1)],
    ['后面多出了内容', Buffer.concat([good, Buffer.from('x')])],
    ['步骤长得离谱', Buffer.concat([good.subarray(0, 8), Buffer.from([255, 255, 255, 255]), good.subarray(12)])],
    ['步骤不是 JSON', withSteps('{不是')],
    ['步骤不是一组一组的', withSteps({ 0: [3_000, 0, old.length] })],
    ['步骤里有别的', withSteps([[3_000, 0, `${old.length}`]])],
    ['步骤里有负数', withSteps([[3_000, -5, old.length]])],
    ['要的比旧的还多', withSteps([[3_000, 10, old.length]])],
    ['拼出来不够', withSteps([[3_000, 0, 10]])],
    [
      '拼出来太多',
      withSteps([
        [3_000, 0, old.length],
        [0, 0, 1],
      ]),
    ],
  ]
  for (const [what, patch] of cases) {
    writeFileSync(at('bad'), patch)
    await expect(applyPatch(at('before'), at('bad'), at('out'), size), what).rejects.toThrow(BadPackageError)
  }
  // 旧的比做的时候短。
  writeFileSync(at('shorter'), old.subarray(0, 1_000))
  await expect(applyPatch(at('shorter'), at('patch'), at('out'), size)).rejects.toThrow(BadPackageError)
  // 主机要退出了，马上停。
  await expect(applyPatch(at('before'), at('patch'), at('out'), size, AbortSignal.abort())).rejects.toThrow()
})
