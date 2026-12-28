import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/** 192 位随机数，登录密钥和邀请码都用它。 */
export const newSecret = (): string => randomBytes(24).toString('base64url')

/** 数据库里只存摘要，拿到数据库也登录不了。 */
export const digest = (secret: string): string => createHash('sha256').update(secret).digest('hex')

export const sameSecret = (a: string, b: string): boolean =>
  timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)))
