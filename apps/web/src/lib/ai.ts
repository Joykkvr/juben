import { api } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { call } from './api.ts'

/** 有没有能用的模型，有哪些，先选好的是哪一个。 */
export const useAi = () => useQuery({ queryKey: ['ai'], queryFn: () => call(api.ai) })

/** 写的时候能选的模型，先选好的排在最前面。只有一个就不用选，是空的。 */
export function useModelChoices() {
  const { data } = useAi()
  if (!data || data.models.length < 2) return []
  const isFirst = ({ key }: { key: string }) => key === data.model
  return [...data.models.filter(isFirst), ...data.models.filter((choice) => !isFirst(choice))]
}
