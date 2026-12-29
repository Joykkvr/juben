import { api } from '@juben/contract'
import type { Thread } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { call } from '@/lib/api.ts'

/** 一份剧本的全部评论。有变化时主机会通知，见 session.ts。 */
export const threadsKey = (scriptId: string) => ['comments', scriptId]
export const useThreads = (scriptId: string) =>
  useQuery({
    queryKey: threadsKey(scriptId),
    queryFn: () => call(api.comments, { params: { id: scriptId } }),
  })

/** 每个内容块有几条没解决的评论。 */
export function countOpen(threads: readonly Thread[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const { blockId, resolved } of threads) if (!resolved) counts.set(blockId, (counts.get(blockId) ?? 0) + 1)
  return counts
}
