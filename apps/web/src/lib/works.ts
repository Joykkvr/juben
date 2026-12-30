import { api } from '@juben/contract'
import type { Work } from '@juben/contract'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { call, queryClient } from './api.ts'

const query = queryOptions({ queryKey: ['works'], queryFn: () => call(api.works) })

/** 成品清单：等着做的剧本，和做好的片子。 */
export const useWorks = () => useQuery(query)
/** 马上重新读一遍，眼前的清单也跟着换。正在读的那次可能是早一步的，不等它。 */
export async function readWorks() {
  await queryClient.cancelQueries(query)
  return queryClient.fetchQuery({ ...query, staleTime: 0, retry: false })
}

/** 要动手的在前面。 */
export const WORK_STATES = ['待制作', '已出片', '已发布'] as const
export type WorkState = (typeof WORK_STATES)[number]

/** 状态不存，看填了什么。 */
export const stateOf = ({ posts }: Pick<Work, 'posts'>): WorkState => (posts.length > 0 ? '已发布' : '已出片')
