const DAY = { month: 'numeric', day: 'numeric' } as const
const CLOCK = { hour: '2-digit', minute: '2-digit', hour12: false } as const
const dateTime = new Intl.DateTimeFormat('zh-CN', { ...DAY, ...CLOCK })
const date = new Intl.DateTimeFormat('zh-CN', DAY)
const day = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' })
const fullDay = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
const clock = new Intl.DateTimeFormat('zh-CN', CLOCK)

export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso))
export const formatDate = (iso: string): string => date.format(new Date(iso))
export const formatClock = (at: Date): string => clock.format(at)
/** 「2026-12-30」，按这台电脑上的日子。 */
export const isoDay = (at: Date): string =>
  [at.getFullYear(), ...[at.getMonth() + 1, at.getDate()].map((part) => String(part).padStart(2, '0'))].join('-')

/** 「860 MB」「3.4 GB」「431 GB」「1.2 TB」。 */
export function formatBytes(bytes: number): string {
  const [value, unit] = bytes >= 1e12 ? [bytes / 1e12, 'TB'] : bytes >= 1e9 ? [bytes / 1e9, 'GB'] : [bytes / 1e6, 'MB']
  return `${Number(value.toFixed(value < 100 ? 1 : 0))} ${unit}`
}

/** 「第一集」「第二集」「第三集」等 5 份剧本 */
export const formatTitles = (titles: string[]): string =>
  titles
    .slice(0, 3)
    .map((title) => `「${title}」`)
    .join('') + (titles.length > 3 ? `等 ${titles.length} 份剧本` : '')

/** 「今天」「昨天」「12月28日」，不是今年的带上年份。 */
export function formatDay(iso: string, now = new Date()): string {
  const at = new Date(iso)
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const ago = Math.round((midnight(now) - midnight(at)) / 86_400_000)
  if (ago === 0) return '今天'
  if (ago === 1) return '昨天'
  return (at.getFullYear() === now.getFullYear() ? day : fullDay).format(at)
}

/** 「今天 09:05」「12月28日 03:00」。 */
export const formatMoment = (iso: string): string => `${formatDay(iso)} ${formatClock(new Date(iso))}`

const yuan = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** 花了多少钱：「¥12.34」。写一份常常只要几分钱，不到一分的也要看得出花了。 */
export const formatCost = (cost: number): string => (cost > 0 && cost < 0.01 ? '不到 ¥0.01' : `¥${yuan.format(cost)}`)
/** 单价：「¥4」「¥0.5」。 */
export const formatPrice = (price: number): string => `¥${Number(price.toFixed(4))}`

/** 「48 秒」「2 分 5 秒」。 */
export function formatSeconds(seconds: number): string {
  const whole = Math.round(seconds)
  if (whole < 60) return `${whole} 秒`
  const rest = whole % 60
  return `${Math.floor(whole / 60)} 分${rest ? ` ${rest} 秒` : ''}`
}
