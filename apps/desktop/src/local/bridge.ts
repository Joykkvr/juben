import type { Backup } from '@juben/shell/backup'
import type { Place } from '../place.ts'

/** 放着备份的文件夹，和里面的备份，新的在前。 */
export interface BackupPlace {
  directory: string
  backups: Backup[]
}

export interface RestoreChoice {
  /** 备份在哪个文件夹。 */
  from: string
  /** 哪一份。 */
  name: string
  /** 剧本放在哪里。 */
  to: string
}

/** 自带页面现在该显示什么。 */
export type Screen =
  /** 选用途。place 是建议的数据位置。 */
  | { t: 'choose'; place: Place }
  | { t: 'wait'; text: string }
  /** 主机没有启动成功。isDamaged 是剧本数据坏了，要从备份恢复。 */
  | { t: 'failed'; reason: string; isDamaged: boolean }
  | { t: 'unreachable'; url: string; reason: string }

/** 自带页面能让外壳做的事，挂在 window.local 上。做不成时抛出原因，直接给用户看。 */
export interface LocalBridge {
  isMac: boolean
  /** 打开时叫一次，以后每次变了再叫。 */
  onScreen(show: (screen: Screen) => void): void
  /** 选一个文件夹放数据。没选就返回 null。 */
  pickPlace(): Promise<Place | null>
  becomeHost(directory: string): Promise<void>
  /** 从备份恢复时先填好的：知道的备份，没有就是 null；和剧本放在哪里。 */
  suggestRestore(): Promise<{ from: BackupPlace | null; to: string }>
  /** 选备份所在的文件夹。没选就返回 null。 */
  pickBackups(): Promise<BackupPlace | null>
  /** 选恢复出来的剧本放在哪里。没选就返回 null。 */
  pickFreePlace(): Promise<string | null>
  /** 恢复一份备份，这台电脑从此当主机。 */
  restore(choice: RestoreChoice, onProgress: (done: number) => void): Promise<void>
  /** 用邀请链接加入。以前加入过的，只填地址也行。 */
  join(text: string): Promise<void>
  retry(): Promise<void>
  /** 主机换了地址。 */
  moveTo(address: string): Promise<void>
  chooseAgain(): Promise<void>
  openLog(): Promise<void>
}
