export const DEFAULT_TARGET_SECONDS = 15
export const MAX_SECONDS = 600

/** 时长保留一位小数。一律先换成「十分之一秒」的整数再相加，避免 0.1 + 0.2 这类误差。 */
export function toTenths(seconds: number): number {
  return Math.round(seconds * 10)
}

/** 「3」「3.5」「3.5s」「3.5 秒」都认；空白、0、负数和超出上限的返回 null。 */
export function parseSeconds(input: string): number | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*$/i.exec(input)
  if (!match) return null
  const tenths = toTenths(Number(match[1]))
  return tenths > 0 && tenths <= MAX_SECONDS * 10 ? tenths / 10 : null
}

/** 写进镜头标记用：3 → 「3」，3.5 → 「3.5」。 */
export function formatSeconds(seconds: number): string {
  return String(toTenths(seconds) / 10)
}

/** 显示合计用，固定一位小数：15 → 「15.0」。 */
export function formatTotal(tenths: number): string {
  return (tenths / 10).toFixed(1)
}
