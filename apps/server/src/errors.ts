import type { ErrorCode } from '@juben/contract'

/** 可以直接告诉用户的错误。其他错误一律显示「主机出错了」，细节只写日志。 */
export class ApiError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export const notFound = (what: string) => new ApiError('not_found', `${what}不存在，可能已经被删除`)

/** 已批准的剧本都锁着。 */
export const lockedError = (action: string) => new ApiError('conflict', `已批准的剧本要先退回草稿才能${action}`)

/** 没有重新填密钥，保存的时候发现存着的已经换了。 */
export const changedMeanwhile = (what: string) =>
  new ApiError('conflict', `刚才别人换了${what}，所以没有保存。请看一眼现在填的，再保存一次`)
