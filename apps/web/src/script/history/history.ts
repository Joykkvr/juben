import { api } from '@juben/contract'
import type { HistoryItem, VersionKind } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { call } from '@/lib/api.ts'
import { formatDateTime } from '@/lib/format.ts'

export type Version = Extract<HistoryItem, { type: 'version' }>
export type ScriptEvent = Extract<HistoryItem, { type: 'event' }>

/** 一份剧本的版本和记录，从新到旧。有变化时主机会通知，见 session.ts。 */
export const historyKey = (scriptId: string) => ['history', scriptId]
export const useHistory = (scriptId: string) =>
  useQuery({
    queryKey: historyKey(scriptId),
    queryFn: () => call(api.history, { params: { id: scriptId } }),
  })

const KIND_NAMES: Record<VersionKind, string> = {
  auto: '自动保存',
  manual: '手动保存',
  before_restore: '恢复之前的内容',
  approval: '批准的版本',
}
export const nameOf = ({ kind, name }: Version): string => name ?? KIND_NAMES[kind]

const EVENT_NAMES = { submit: '提交批准', withdraw: '撤回了提交', reopen: '退回草稿' } as const

/** 「恢复到 12/28 14:32 的「第一稿」」。那个版本可能已经过期清掉了。 */
export function sayEvent({ action, version }: ScriptEvent, versions: readonly Version[]): string {
  if (action !== 'restore') return EVENT_NAMES[action]
  const target = versions.find(({ id }) => id === version)
  return target ? `恢复到 ${formatDateTime(target.at)} 的「${nameOf(target)}」` : '恢复到一个旧版本'
}
