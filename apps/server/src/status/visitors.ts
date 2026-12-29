import { UPGRADE_CHECK_MS } from '@juben/contract'

/** 切到后台的窗口，浏览器会把它的定时器放慢，两次之间最多隔两倍的时间，再留一点余地。 */
const GONE_AFTER_MS = 2.5 * UPGRADE_CHECK_MS

/** 每台电脑上一次来是什么时候，用来知道谁开着 Plume。只记在内存里，主机重新启动后，一两分钟就又齐了。 */
export class Visitors {
  private readonly lastVisits = new Map<string, number>()

  note(deviceId: string): void {
    this.lastVisits.set(deviceId, Date.now())
  }

  /** 这会儿还开着 Plume 的电脑。 */
  get present(): string[] {
    const since = Date.now() - GONE_AFTER_MS
    return [...this.lastVisits].filter(([, at]) => at >= since).map(([deviceId]) => deviceId)
  }
}
