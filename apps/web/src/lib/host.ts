import { api } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { call } from './api.ts'

/** 主机那台电脑现在怎么样，只有管理员能问。隔 everyMs 问一次，正在备份时问得勤一点，好看到什么时候做完。 */
export const useHostStatus = (everyMs: number, enabled = true) =>
  useQuery({
    queryKey: ['host'],
    queryFn: () => call(api.hostStatus),
    refetchInterval: ({ state }) => (state.data?.backup.isRunning ? 1_000 : everyMs),
    enabled,
  })
