import { createReadStream, createWriteStream } from 'node:fs'
import { open, readFile, stat } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { BadPackageError, Reader } from './upgrade.ts'

/**
 * 小更新包：从某一版更新到新版时，只装着那一版里没有的内容。主机用它和自己放着的那一版，拼出完整的更新包。
 *
 *   8 字节   固定的标记
 *   4 字节   步骤的长度，小端
 *   步骤     JSON，照着做一遍就拼好了
 *   新内容   一段接一段
 *
 * 它自己没有签名。拼出来的是完整的更新包，照样要核对签名和里面的每个安装包。
 */
const MARK = 'PLUMEPT1'
const MAX_STEPS_BYTES = 8 * 1024 ** 2

/** 先取 fresh 个字节的新内容，再从旧的第 start 个字节起抄 size 个。 */
type Step = [fresh: number, start: number, size: number]

const unusable = () => new BadPackageError('小更新包坏了，或者和主机上放着的那一版对不上')

/** 照着小更新包，用 from 拼出完整的更新包，存到 file。size 是完整的有多大。内容对不对由后面核对。 */
export async function applyPatch(
  from: string,
  patch: string,
  file: string,
  size: number,
  signal?: AbortSignal,
): Promise<void> {
  const old = await open(from)
  const reader = new Reader(createReadStream(patch))
  try {
    const steps = await readSteps(reader, (await old.stat()).size, size)
    const whole = async function* () {
      for (const [fresh, start, length] of steps) {
        yield* reader.stream(fresh)
        yield* copy(old, start, length)
      }
      if (!(await reader.isAtEnd())) throw unusable()
    }
    await pipeline(whole, createWriteStream(file), { signal })
  } finally {
    await reader.close()
    await old.close()
  }
}

/** 从 start 起一块一块读出 size 个字节。 */
async function* copy(file: FileHandle, start: number, size: number): AsyncGenerator<Uint8Array> {
  for (let done = 0; done < size;) {
    const chunk = Buffer.allocUnsafe(Math.min(size - done, 1024 ** 2))
    const { bytesRead } = await file.read(chunk, 0, chunk.length, start + done)
    if (bytesRead === 0) throw unusable()
    yield chunk.subarray(0, bytesRead)
    done += bytesRead
  }
}

async function readSteps(reader: Reader, available: number, size: number): Promise<Step[]> {
  const start = await reader.take(MARK.length + 4)
  const length = start.readUInt32LE(MARK.length)
  if (start.toString('latin1', 0, MARK.length) !== MARK || length > MAX_STEPS_BYTES) throw unusable()
  const text = (await reader.take(length)).toString()
  let steps: unknown
  try {
    steps = JSON.parse(text)
  } catch {
    throw unusable()
  }
  if (!Array.isArray(steps) || !steps.every(isStep)) throw unusable()
  let total = 0
  for (const [fresh, from, count] of steps) {
    if (from + count > available) throw unusable()
    total += fresh + count
  }
  if (total !== size) throw unusable()
  return steps
}
const isStep = (step: unknown): step is Step =>
  Array.isArray(step) && step.length === 3 && step.every((one) => Number.isSafeInteger(one) && one >= 0)

/** 做一个从 from 更新到 to 的小更新包，存到 file。返回它有多大。两个都读进内存，只在发布时用。 */
export async function buildPatch(from: string, to: string, file: string): Promise<number> {
  const [old, next] = await Promise.all([readFile(from), readFile(to)])
  const steps = compare(old, next)
  const text = Buffer.from(JSON.stringify(steps))
  const start = Buffer.alloc(MARK.length + 4)
  start.write(MARK, 'latin1')
  start.writeUInt32LE(text.length, MARK.length)
  await pipeline(function* () {
    yield start
    yield text
    let at = 0
    for (const [fresh, , size] of steps) {
      yield next.subarray(at, at + fresh)
      at += fresh + size
    }
  }, createWriteStream(file))
  return (await stat(file)).size
}

/** 旧的每隔这么多字节记一处。一样的内容比它短就可能找不到，当成新的。 */
const BLOCK = 1024
const BASE = 0x01000193
/** 一块里最前面那个字节，算进去时乘了多少。 */
const TOP = Array.from({ length: BLOCK - 1 }).reduce<number>((product) => Math.imul(product, BASE), 1)

function hashOf(bytes: Uint8Array, start: number): number {
  let hash = 0
  for (let at = start; at < start + BLOCK; at++) hash = (Math.imul(hash, BASE) + bytes[at]!) | 0
  return hash
}

/** 找出 next 里哪些内容 old 里已经有了，不管挪到了哪里。 */
function compare(old: Buffer, next: Buffer): Step[] {
  const places = new Map<number, number>()
  for (let at = 0; at + BLOCK <= old.length; at += BLOCK) {
    const hash = hashOf(old, at)
    if (!places.has(hash)) places.set(hash, at)
  }

  const steps: Step[] = []
  // done 之前的都有着落了。
  let done = 0
  for (let at = 0, hash: number | null = null; at + BLOCK <= next.length;) {
    hash ??= hashOf(next, at)
    const place = places.get(hash)
    if (place === undefined || next.compare(old, place, place + BLOCK, at, at + BLOCK) !== 0) {
      // 往后挪一个字节：去掉最前面的，添上后面的。
      hash = (Math.imul(hash - Math.imul(next[at]!, TOP), BASE) + (next[at + BLOCK] ?? 0)) | 0
      at++
      continue
    }
    // 往前、往后还有一样的，都算进来。
    let [before, size] = [0, BLOCK]
    while (at - before > done && place > before && next[at - before - 1] === old[place - before - 1]) before++
    while (at + size < next.length && place + size < old.length && next[at + size] === old[place + size]) size++
    steps.push([at - before - done, place - before, before + size])
    at = done = at + size
    hash = null
  }
  if (done < next.length) steps.push([next.length - done, 0, 0])
  return steps
}
