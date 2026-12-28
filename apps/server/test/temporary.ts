import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'

const cleanups: (() => Promise<unknown> | void)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** 这条测试结束后执行，后登记的先执行。 */
export const later = (cleanup: () => Promise<unknown> | void) => void cleanups.push(cleanup)

export function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'juben-'))
  // Windows 上程序刚退出时文件可能还占着，多试几次。
  later(() => rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  return directory
}
