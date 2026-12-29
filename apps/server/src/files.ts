import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// 打包成应用时，这几样东西按同样的相对位置放在一起，所以这里不用管是不是打包过的。
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export const MIGRATIONS_DIR = at('../prisma/migrations')
export const WEB_DIR = at('../../web/dist')
export const UPGRADE_KEY_FILE = at('../upgrade-key.pem')
/** 做备份的线程。只有它的位置和仓库里不一样：打包以后也是单独的一个文件，放在主机代码旁边。 */
export const BACKUP_WORKER = at(import.meta.url.endsWith('.ts') ? './backup/worker.ts' : './backup-worker.mjs')
export const { version: VERSION } = JSON.parse(readFileSync(at('../../../package.json'), 'utf8')) as { version: string }
