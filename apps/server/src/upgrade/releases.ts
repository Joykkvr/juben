import { open } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { RELEASE_FILE, RELEASES_URL } from '@juben/shell'
import type { Release } from '@juben/shell'
import { z } from 'zod'
import { ApiError } from '../errors.ts'
import { parseJson } from '../outside.ts'

export const MAX_PACKAGE_BYTES = 1024 ** 3
const MAX_NEWS_BYTES = 64 * 1024

/** 上网的一种办法，用起来和自带的 fetch 一样。 */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>

/** 各种情况下等多久，测试时调短。 */
export interface ReleasePatience {
  /** 隔多久看一次有没有新版。 */
  checkMs: number
  /** 没有看成的，隔这么久再看。刚开机时可能还没有连上网。 */
  recheckMs: number
  /** 这么久没有新内容就断开。 */
  silenceMs: number
  /** 下载断了，隔这么久再接着下。连着几次一点都没有多下到就往后数，有几个就再试几次。 */
  retryMs: readonly number[]
}
export const RELEASE_PATIENCE: ReleasePatience = {
  checkMs: 30 * 60_000,
  recheckMs: 5 * 60_000,
  silenceMs: 30_000,
  retryMs: [1_000, 3_000, 10_000, 30_000],
}

// 要拼进地址里。
const versionSchema = z.string().regex(/^\d+\.\d+\.\d+$/)
const sizeSchema = z.number().int().positive().max(MAX_PACKAGE_BYTES)
const releaseSchema = z.object({
  version: versionSchema,
  notes: z.array(z.string()),
  size: sizeSchema,
  // 没有写、写得不对都不要紧，下整个就行。
  patches: z.array(z.object({ from: versionSchema, size: sizeSchema })).catch([]),
}) satisfies z.ZodType<Release>

/** 要下载的一个文件：在哪一版里，叫什么，有多大。 */
export interface Download {
  version: string
  name: string
  size: number
}

const problem = (message: string) => new ApiError('invalid', message)
const wrongSize = () => problem('下载到的新版和说明的大小对不上，没有安装')
const notGithub = () => problem('收到的不是 GitHub 的回答，看看主机那台电脑能不能上网')

function refusal(status: number): ApiError {
  if (status === 404) return problem('GitHub 上找不到 Plume 的新版，仓库可能改名了，或者不公开了')
  // 已经下到了最后，还没有够数。
  if (status === 416) return wrongSize()
  return status === 429 || status >= 500 ? problem('GitHub 太忙了，过一会儿再试') : notGithub()
}

/** 从 GitHub 看最新是哪一版，下载它的文件。 */
export class Releases {
  private readonly ways: readonly Fetch[]
  private readonly patience: ReleasePatience

  /** ways 是几种上网的办法，前面的连不上就用后面的。 */
  constructor(ways: readonly Fetch[], patience: ReleasePatience) {
    this.ways = ways
    this.patience = patience
  }

  /** 最新发布的是哪一版。没有看成时，抛出来的原因可以直接给用户看。 */
  async latest(signal: AbortSignal): Promise<Release> {
    for (const way of this.ways) {
      try {
        return await this.get(way, `/latest/download/${RELEASE_FILE}`, 0, signal, readNews)
      } catch (error) {
        if (error instanceof ApiError) throw error
      }
    }
    throw problem('连不上 GitHub，看看主机那台电脑能不能上网')
  }

  /** 把一个文件下到 file。断了就接着下，不从头来。只管下完，内容对不对由后面核对。 */
  async download(
    { version, name, size }: Download,
    file: string,
    onProgress: (done: number) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const out = await open(file, 'a')
    let got = 0
    const save = async (response: Response, chunks: AsyncIterable<Uint8Array>) => {
      // 对方没有理会从哪里接着下，给的是从头开始的。
      if (response.status !== 206 && got > 0) {
        await out.truncate(0)
        got = 0
      }
      for await (const chunk of chunks) {
        if (got + chunk.length > size) throw wrongSize()
        await out.appendFile(chunk).catch(cannotSave)
        got += chunk.length
        onProgress(got / size)
      }
    }
    try {
      for (let misses = 0; got < size;) {
        const before = got
        const way = this.ways[misses % this.ways.length]!
        await this.get(way, `/download/v${version}/${name}`, got, signal, save).catch((error) => {
          if (signal.aborted || error instanceof ApiError) throw error
        })
        if (got === size) break
        misses = got > before ? 0 : misses + 1
        const delay = this.patience.retryMs[Math.max(misses - 1, 0)]
        if (delay === undefined) {
          throw problem('从 GitHub 下载新版时一直断线，没有下完。可以再试一次，或者把更新包放到主机上')
        }
        await wait(delay, undefined, { signal })
      }
    } finally {
      await out.close()
    }
  }

  /** 发一次请求，边收边交给 read。一直没有新内容、外面叫停，都马上断开。 */
  private async get<T>(
    way: Fetch,
    path: string,
    from: number,
    signal: AbortSignal,
    read: (response: Response, chunks: AsyncIterable<Uint8Array>) => Promise<T>,
  ): Promise<T> {
    const hangUp = new AbortController()
    const timer = setTimeout(() => hangUp.abort(), this.patience.silenceMs)
    try {
      const response = await way(RELEASES_URL + path, {
        headers: { 'user-agent': 'Plume', ...(from > 0 && { range: `bytes=${from}-` }) },
        signal: AbortSignal.any([signal, hangUp.signal]),
      })
      timer.refresh()
      if (!response.ok) throw refusal(response.status)
      const chunks = (async function* () {
        for await (const chunk of response.body ?? []) {
          timer.refresh()
          yield chunk
        }
      })()
      return await read(response, chunks)
    } finally {
      clearTimeout(timer)
      hangUp.abort()
    }
  }
}

async function readNews(_response: Response, chunks: AsyncIterable<Uint8Array>): Promise<Release> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const chunk of chunks) {
    size += chunk.length
    if (size > MAX_NEWS_BYTES) throw notGithub()
    parts.push(chunk)
  }
  const { data } = releaseSchema.safeParse(parseJson(Buffer.concat(parts).toString()))
  if (!data) throw notGithub()
  return data
}

function cannotSave(error: NodeJS.ErrnoException): never {
  console.error('更新包写不进硬盘：', error)
  throw problem(error.code === 'ENOSPC' ? '主机硬盘写满了，请清理以后再试' : '新版写不进主机的硬盘')
}
