import { createServer } from 'node:http'
import type { ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Release } from '@juben/shell'
import type { Fetch } from '../src/upgrade/releases.ts'

const RELEASES = '/Joykkvr/juben/releases'

/** 假的 GitHub，只有取新版要用的几个地址。和真的一样，先跳转到放文件的地方。 */
export async function startGithub() {
  const state = {
    /** 最新那一版的说明，直接写文字就原样给。null 是没有发布过。 */
    news: null as Release | string | null,
    /** 那一版的更新包，和从哪一版更新时用的小更新包。 */
    file: Buffer.alloc(0),
    patches: {} as Record<string, Buffer>,
    /** 不管要什么都这样答，比如 503。 */
    status: null as number | null,
    /** 问了没有反应。 */
    isSilent: false,
    /** 给到这么多就断开。 */
    cutAfter: Infinity,
    /** 认不认「从哪里接着下」。 */
    canResume: true,
  }
  /** 每次下载更新包、小更新包是从哪里开始的。 */
  const starts: number[] = []
  const patchStarts: number[] = []
  let [checks, closed] = [0, 0]
  let gate: Promise<void> | null = null

  const give = async (response: ServerResponse, content: Buffer) => {
    const half = Math.ceil(content.length / 2)
    const isCut = content.length > state.cutAfter
    const sent = content.subarray(0, isCut ? state.cutAfter : content.length)
    response.write(sent.subarray(0, half))
    if (gate) await gate
    response.write(sent.subarray(half))
    // 断线之前先让已经给出去的送到。
    if (isCut) setTimeout(() => response.destroy(), 20)
    else response.end()
  }

  const server = createServer((request, response) => {
    response.on('close', () => closed++)
    const path = request.url!
    if (state.isSilent) return
    if (state.status) return void response.writeHead(state.status).end('<html>出错了</html>')
    if (path.startsWith(RELEASES)) {
      const isNews = path === `${RELEASES}/latest/download/latest.json`
      if (isNews) checks++
      const version = typeof state.news === 'object' ? state.news?.version : undefined
      const names: Record<string, string> = { [`Plume-${version}.upgrade`]: 'package' }
      for (const from of Object.keys(state.patches)) names[`Plume-${version}-from-${from}.patch`] = from
      const file = isNews ? 'news' : names[path.replace(`${RELEASES}/download/v${version}/`, '')]
      if (!state.news || !file) return void response.writeHead(404).end('Not Found')
      return void response.writeHead(302, { location: `/files/${file}` }).end()
    }
    if (path === '/files/news') {
      return void response.end(typeof state.news === 'string' ? state.news : JSON.stringify(state.news))
    }
    const from = state.canResume ? Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? '')?.[1] ?? 0) : 0
    const patch = state.patches[path.replace('/files/', '')]
    const file = patch ?? state.file
    ;(patch ? patchStarts : starts).push(from)
    if (from > 0 && from >= file.length) return void response.writeHead(416).end()
    const rest = file.subarray(from)
    response.writeHead(from > 0 ? 206 : 200, {
      'content-type': 'application/octet-stream',
      'content-length': rest.length,
      ...(from > 0 && { 'content-range': `bytes ${from}-${file.length - 1}/${file.length}` }),
    })
    void give(response, rest)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  return {
    url,
    state,
    starts,
    patchStarts,
    /** 来看过几次有没有新版。 */
    get checks() {
      return checks
    },
    /** 有几个请求已经结束了，不管是给完了还是断开了。 */
    get closed() {
      return closed
    },
    /** 主机上网用的办法。只认写死的那个地址，不会连到真的 GitHub。 */
    fetch: ((to, init) => {
      if (!to.startsWith(`https://github.com${RELEASES}/`)) throw new Error(`不该去要 ${to}`)
      return fetch(to.replace('https://github.com', url), init)
    }) satisfies Fetch,
    /** 发布一版。patches 是从哪一版更新时用的小更新包。 */
    publish(version: string, file: Buffer, notes = ['改好了几处小毛病。'], patches: Record<string, Buffer> = {}) {
      const sizes = Object.entries(patches).map(([from, { length: size }]) => ({ from, size }))
      state.news = { version, notes, size: file.length, patches: sizes }
      state.file = Buffer.from(file)
      state.patches = patches
    },
    /** 从现在起，文件都只给一半就停住，直到放行。 */
    hold() {
      let release = () => {}
      gate = new Promise<void>((done) => (release = done))
      return () => {
        gate = null
        release()
      }
    },
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}
