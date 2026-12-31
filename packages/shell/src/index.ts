/** 桌面外壳、主机、页面三方之间的约定。它们互不引用对方的代码，只认这里写的。 */

export const DEFAULT_PORT = 5190
/** 整个更新包：管理员往这里传，其他人的应用从这里取。 */
export const UPGRADE_PACKAGE_PATH = '/api/upgrade/package'
/** 更新包开头的 8 个字节。 */
export const UPGRADE_MARK = 'PLUMEUP1'
/** a 比 b 新时大于 0。1.10.0 比 1.9.0 新。 */
export const compareVersions = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true })

/** 新版都发布在这个公开的仓库里，不用密钥。地址写死，不从收到的内容里取。 */
export const RELEASES_URL = 'https://github.com/Joykkvr/juben/releases'
/** 发布新版时和更新包放在一起的说明。主机先看它，再决定要不要下载更新包。 */
export interface Release {
  version: string
  /** 改了什么，一条一行。 */
  notes: string[]
  /** 更新包有多大。 */
  size: number
  /** 主机上放着这几版的更新包时，不用下整个，只下变化的部分。 */
  patches: { from: string; size: number }[]
}
export const RELEASE_FILE = 'latest.json'
export const packageName = (version: string): string => `Plume-${version}.upgrade`
/** 从 from 更新到 version 的小更新包，里面是什么见 patch.ts。 */
export const patchName = (version: string, from: string): string => `Plume-${version}-from-${from}.patch`

/** 从粘贴的文字里找出邀请链接。同事发来的消息里常常还有别的话。 */
export const findInvite = (text: string): string | null => /http:\/\/[^\s/]+\/join#[\w-]+/i.exec(text)?.[0] ?? null

/** 主机告诉外壳的。 */
export type HostMessage =
  /** 能用了。钥匙用消息告诉外壳，不写在启动参数里，免得这台电脑上的其他账号看到。 */
  | { t: 'ready'; port: number; ownerKey: string }
  /** 启动不了，随后就退出。isDamaged 是数据库文件坏了，要从备份恢复。 */
  | { t: 'failed'; message: string; isDamaged: boolean }
  /** 管理员点了更新，更新包放在 file。 */
  | { t: 'install'; file: string }

/** 外壳告诉主机的。 */
export type ShellMessage =
  /** 存好再退出。 */
  | { t: 'stop' }
  /** 没有换成新版，原因给大家看。 */
  | { t: 'install-failed'; message: string }
  /** 以后备份到这个文件夹，马上先做一次。 */
  | { t: 'back-up-to'; directory: string }

/** 在应用里打开主机的页面时，页面能用的几个功能，挂在 window.plume 上。用浏览器打开时没有。 */
export interface ShellBridge {
  /** 这台电脑是哪一种，和更新包里的安装包对应。 */
  target: string
  /** 装在这台电脑上的是哪一版。只有外壳变了才重新装，所以常常比主机的旧。 */
  version: string
  /** 外壳的代码标识，变了才需要在这台电脑上装新版。 */
  shell: string
  /** 主机那台电脑的外壳跟着主机一起更新，不用单独装。 */
  isHost: boolean
  /** 从主机取安装包，装好后重新打开。没装成时抛出原因。 */
  upgrade(onProgress: (done: number) => void): Promise<void>
  /** 换成用这个邀请链接加入。 */
  join(link: string): Promise<void>
  /** 重新选这台电脑当主机还是加入别人。问过用户才会换。 */
  chooseAgain(): Promise<void>
  /** 选以后备份到哪里，选好马上备份一次。只有主机那台电脑上能用。 */
  chooseBackupPlace(): Promise<void>
  /** 登录这台电脑时要不要自动打开 Plume。0.5.4 以前的外壳没有。 */
  openAtLogin?: { isOn(): Promise<boolean>; turn(isOn: boolean): Promise<void> }
}

/** 数据文件夹里的数据库文件。外壳看有没有它，就知道这里是不是已经有剧本了。 */
export const DATABASE_FILE = 'plume.db'
/** 登录密钥放在这个 cookie 里。主机换了地址时，外壳把它带到新地址去，不用重新加入。 */
export const LOGIN_COOKIE = 'juben_key'

/** 安装包按这个区分：darwin-arm64、win32-x64。 */
export const targetOf = ({ platform, arch }: { platform: string; arch: string }): string => `${platform}-${arch}`
