const DAY = { month: 'numeric', day: 'numeric' } as const
const CLOCK = { hour: '2-digit', minute: '2-digit', hour12: false } as const
const dateTime = new Intl.DateTimeFormat('zh-CN', { ...DAY, ...CLOCK })
const date = new Intl.DateTimeFormat('zh-CN', DAY)
const clock = new Intl.DateTimeFormat('zh-CN', CLOCK)

export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso))
export const formatDate = (iso: string): string => date.format(new Date(iso))
export const formatClock = (at: Date): string => clock.format(at)
