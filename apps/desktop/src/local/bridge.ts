import type { Place } from '../place.ts'

/** 自带页面现在该显示什么。 */
export type Screen =
  /** 选用途。place 是建议的数据位置。 */
  | { t: 'choose'; place: Place }
  | { t: 'wait'; text: string }
  /** 主机没有启动成功。 */
  | { t: 'failed'; reason: string }
  | { t: 'unreachable'; url: string; reason: string }

/** 自带页面能让外壳做的事，挂在 window.local 上。做不成时抛出原因，直接给用户看。 */
export interface LocalBridge {
  isMac: boolean
  /** 打开时叫一次，以后每次变了再叫。 */
  onScreen(show: (screen: Screen) => void): void
  /** 选一个文件夹放数据。没选就返回 null。 */
  pickPlace(): Promise<Place | null>
  becomeHost(directory: string): Promise<void>
  /** 用邀请链接加入。以前加入过的，只填地址也行。 */
  join(text: string): Promise<void>
  retry(): Promise<void>
  /** 主机换了地址。 */
  moveTo(address: string): Promise<void>
  chooseAgain(): Promise<void>
  openLog(): Promise<void>
}
