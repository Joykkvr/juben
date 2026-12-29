import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'

const MAX_BYTES = 5 * 1024 * 1024

export const logFile = () => join(app.getPath('userData'), 'logs/plume.log')

/** 太大了就换一个新的，上一个留着。 */
export function openLog(): void {
  const file = logFile()
  mkdirSync(dirname(file), { recursive: true })
  if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(file, `${file}.old`)
}

/** 主机的输出和外壳自己的错误都写在这里。出问题时，用户点「打开日志」就能发给我们。 */
export function log(text: string): void {
  appendFileSync(logFile(), `${new Date().toLocaleString('sv')} ${text.trimEnd()}\n`)
}
