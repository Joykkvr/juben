import { parentPort, workerData } from 'node:worker_threads'
import { BackupError } from '@juben/shell/backup'
import { makeBackup } from './make.ts'
import type { BackupJob, WorkerMessage } from './make.ts'

/** 在单独的线程里做一份备份，做完就退出。复制和压缩要好几秒，放在主机的主线程里大家会断线。 */
const post = (message: WorkerMessage) => parentPort!.postMessage(message)

/** 给管理员看的原因。 */
function explain(error: unknown): string {
  if (error instanceof BackupError) return error.message
  const { code } = error as NodeJS.ErrnoException
  if (code === 'SQLITE_FULL') return '主机的硬盘满了。'
  if (code?.startsWith('SQLITE_')) return `读主机上的剧本数据时出错（${code}）。`
  if (code === 'ENOSPC' || code === 'EDQUOT') return '备份位置满了。'
  // Mac 问「要不要允许访问」时点了不允许，以后都是这个错。
  if (code === 'EPERM' && process.platform === 'darwin') {
    return '系统不让 Plume 访问备份位置。请在主机的「系统设置 → 隐私与安全性 → 文件与文件夹」里允许 Plume。'
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return '没有权限往备份位置写东西。请换个位置，或者检查那个文件夹的权限。'
  }
  if (code) return `备份位置读写出错（${code}），那块硬盘或 NAS 可能断开了。`
  return '出了意外的错，具体原因在日志里。'
}

let told = 0
/** 每张图片、每一小块数据都会报一次，隔一秒说一声就够了。 */
function onProgress(): void {
  const now = Date.now()
  if (now - told < 1000) return
  told = now
  post({ t: 'progress' })
}

try {
  post({ t: 'done', result: await makeBackup(workerData as BackupJob, onProgress) })
} catch (error) {
  console.error('备份没有做成：', error instanceof BackupError ? error.message : error)
  post({ t: 'failed', reason: explain(error) })
}
