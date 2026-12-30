import { api } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { call } from './api.ts'

/** 能不能从飞书里挑选题来写，还差什么。只读的人问不到。 */
export const useFeishu = () => useQuery({ queryKey: ['feishu'], queryFn: () => call(api.feishu) })
