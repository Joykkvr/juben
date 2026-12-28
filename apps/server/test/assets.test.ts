import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { api, assetSchema, MAX_IMAGE_BYTES, paths } from '@juben/contract'
import { expect, it } from 'vitest'
import type { Computer } from './harness.ts'
import { startTeam } from './harness.ts'

const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
)

function upload(computer: Computer, image: BlobPart, thumbnail: BlobPart = PNG) {
  const form = new FormData()
  form.set('image', new File([image], '../../坏名字.png', { type: 'image/png' }))
  form.set('thumbnail', new File([thumbnail], 't.png'))
  form.set('width', '1')
  form.set('height', '1')
  return computer.fetch(paths.assets, { method: 'POST', body: form })
}

it('上传后能取回原图和缩略图，同一张只存一份', async () => {
  const { owner, dataDir } = await startTeam()
  const [first, second] = [await upload(owner, PNG), await upload(owner, PNG)]
  const { id } = assetSchema.parse(await first.json())
  expect(((await second.json()) as { id: string }).id).toBe(id)
  for (const path of [paths.asset(id), paths.thumbnail(id)]) {
    const response = await owner.fetch(path)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG)
  }
  expect(readdirSync(join(dataDir, 'images', id.slice(0, 2))).sort()).toEqual([id, `${id}.thumb`])
})

it('按内容判断格式：不是图片的拒收，不留下文件', async () => {
  const { owner, dataDir } = await startTeam()
  const response = await upload(owner, '<svg onload="alert(1)"/>')
  expect(response.status).toBe(415)
  expect(existsSync(join(dataDir, 'images'))).toBe(false)
})

it('超过 20 MB 的拒收', async () => {
  const { owner } = await startTeam()
  const big = new Uint8Array(MAX_IMAGE_BYTES + 1)
  big.set(PNG)
  expect((await upload(owner, big)).status).toBe(413)
})

it('没登录的人往别的接口发超大的内容，收到一半就不收了', async () => {
  const { computer } = await startTeam()
  const piece = new Uint8Array(1024 * 1024)
  let sent = 0
  // 不说总共多大，一段一段发。
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 1
      if (sent > 200) controller.close()
      else controller.enqueue(piece)
    },
  })
  const response = await computer().fetch(api.join.path, { method: 'POST', body, duplex: 'half' } as RequestInit)
  expect(response.status).toBe(413)
  expect(sent).toBeLessThan(100)
})

it('没登录看不到图片，只读身份不能上传，编号不能写成路径', async () => {
  const { owner, computer, invite } = await startTeam()
  const { id } = assetSchema.parse(await (await upload(owner, PNG)).json())
  expect((await computer().fetch(paths.asset(id))).status).toBe(401)
  const viewer = await invite('阿青', 'viewer')
  expect((await upload(viewer, PNG)).status).toBe(403)
  expect((await viewer.fetch(paths.asset(id))).status).toBe(200)
  expect((await owner.fetch('/api/assets/..%2F..%2Fjuben.db')).status).toBe(404)
})
