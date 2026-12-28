import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { assetIdSchema, assetSchema, IMAGE_TYPES, MAX_IMAGE_BYTES, paths } from '@juben/contract'
import { ApiError, notFound } from './errors.ts'
import { requireRole } from './http.ts'
import type { App } from './http.ts'
import type { Services } from './services.ts'

const MAX_THUMBNAIL_BYTES = 512 * 1024

/** 按文件内容判断格式，不信文件名和浏览器说的类型。 */
export function sniffImage(bytes: Uint8Array): (typeof IMAGE_TYPES)[number] | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** 图片按内容的 SHA-256 命名存放，同一张只存一份，存好后不再改动。 */
export class AssetStore {
  private readonly directory: string

  constructor(directory: string) {
    this.directory = directory
  }

  path(id: string, thumbnail = false): string {
    return join(this.directory, id.slice(0, 2), thumbnail ? `${id}.thumb` : id)
  }

  /** 先写临时文件再改名，中途断电也不会留下写了一半的图片。 */
  async write(file: string, bytes: Uint8Array): Promise<void> {
    if (existsSync(file)) return
    mkdirSync(dirname(file), { recursive: true })
    const temporary = `${file}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, bytes, { flush: true })
      await rename(temporary, file)
    } finally {
      await rm(temporary, { force: true })
    }
  }
}

async function readImage(value: FormDataEntryValue | null, limit: number, what: string) {
  if (!(value instanceof File)) throw new ApiError('invalid', `缺少${what}`)
  if (value.size > limit)
    throw new ApiError('too_large', `${what}不能超过 ${Math.round(limit / 1024 / 1024) || 0.5} MB`)
  const bytes = new Uint8Array(await value.arrayBuffer())
  const mime = sniffImage(bytes)
  if (!mime) throw new ApiError('unsupported', '只支持 PNG、JPEG、WebP 图片')
  return { bytes, mime }
}

const dimension = (value: FormDataEntryValue | null): number => {
  const pixels = Number(value)
  if (!Number.isInteger(pixels) || pixels < 1 || pixels > 30_000) throw new ApiError('invalid', '图片宽高不对')
  return pixels
}

export function assetRoutes(app: App, { db, assets }: Services): void {
  app.post(paths.assets, async (c) => {
    const { user } = requireRole(c.get('session'), 'editor')
    const declared = Number(c.req.header('content-length') ?? 0)
    if (declared > MAX_IMAGE_BYTES + MAX_THUMBNAIL_BYTES + 10_000) throw new ApiError('too_large', '图片不能超过 20 MB')
    const form = await c.req.formData()
    const image = await readImage(form.get('image'), MAX_IMAGE_BYTES, '图片')
    const thumbnail = await readImage(form.get('thumbnail'), MAX_THUMBNAIL_BYTES, '缩略图')
    const [width, height] = [dimension(form.get('width')), dimension(form.get('height'))]

    const id = createHash('sha256').update(image.bytes).digest('hex')
    await assets.write(assets.path(id), image.bytes)
    await assets.write(assets.path(id, true), thumbnail.bytes)
    const data = { mime: image.mime, width, height, size: image.bytes.byteLength }
    const saved = await db.asset.upsert({
      where: { id },
      create: { id, ...data, uploadedById: user.id, createdAt: new Date() },
      update: {},
    })
    return c.json(assetSchema.parse(saved))
  })

  const serve = (path: string, thumbnail: boolean) =>
    app.get(path, async (c) => {
      requireRole(c.get('session'), 'viewer')
      const id = assetIdSchema.safeParse(c.req.param('id'))
      const row = id.success ? await db.asset.findUnique({ where: { id: id.data } }) : null
      if (!row) throw notFound('图片')
      const bytes = await readFile(assets.path(row.id, thumbnail)).catch(() => null)
      if (!bytes) throw notFound('图片')
      return c.body(new Uint8Array(bytes), 200, {
        'Content-Type': sniffImage(bytes) ?? row.mime,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      })
    })
  serve(paths.asset(':id'), false)
  serve(paths.thumbnail(':id'), true)
}
