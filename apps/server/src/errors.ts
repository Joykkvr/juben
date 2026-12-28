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
