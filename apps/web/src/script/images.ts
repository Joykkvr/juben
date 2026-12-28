import { assetSchema, IMAGE_TYPES, MAX_IMAGE_BYTES, paths, RequestError } from '@juben/contract'
import { request } from '@/lib/api.ts'

/** 缩略图最长边，够故事板的卡片用。 */
const THUMBNAIL_EDGE = 480

function thumbnailOf(bitmap: ImageBitmap): Promise<Blob> {
  const scale = Math.min(1, THUMBNAIL_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')!
  // JPEG 没有透明，抠好的角色图垫白底，否则会变成黑底。
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((done, fail) =>
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('生成缩略图失败'))), 'image/jpeg', 0.85),
  )
}

/** 上传一张参考图，返回它的编号。缩略图在页面里做好一起传，主机不需要图像处理组件。 */
export async function uploadImage(file: File): Promise<string> {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    throw new RequestError('unsupported', '参考图只支持 PNG、JPEG、WebP')
  }
  if (file.size > MAX_IMAGE_BYTES) throw new RequestError('too_large', '单张参考图不能超过 20 MB')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new RequestError('unsupported', `「${file.name}」打不开，文件可能坏了`)
  })
  const form = new FormData()
  form.set('image', file)
  form.set('thumbnail', await thumbnailOf(bitmap))
  form.set('width', String(bitmap.width))
  form.set('height', String(bitmap.height))
  const response = await request(paths.assets, { method: 'POST', body: form })
  return assetSchema.parse(await response.json()).id
}
