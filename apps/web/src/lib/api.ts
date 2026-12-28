import { api, createClient, RequestError, sendChecked } from '@juben/contract'
import type { Me } from '@juben/contract'
import { MutationCache, QueryCache, QueryClient, useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'

const send = (path: string, init: RequestInit) => fetch(path, init)
export const call = createClient(send)
export const request = (path: string, init?: RequestInit) => sendChecked(send, path, init)

export const messageOf = (error: unknown): string =>
  error instanceof RequestError ? error.message : '出错了，请再试一次'

/** 任何请求发现登录失效，都回到「还没有加入」的页面。 */
function onError(error: unknown): void {
  if (error instanceof RequestError && error.code === 'unauthorized') queryClient.setQueryData(['me'], null)
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({
    onError: (error) => {
      onError(error)
      toast.error(messageOf(error))
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      retry: (count, error) => error instanceof RequestError && error.code === 'offline' && count < 2,
    },
    mutations: { onSuccess: () => queryClient.invalidateQueries() },
  },
})

/** 还没登录时是 null。 */
export const useMe = () =>
  useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: () =>
      call(api.me).catch((error: unknown) => {
        if (error instanceof RequestError && error.code === 'unauthorized') return null
        throw error
      }),
  })

/** 执行一个操作。出错时弹提示，成功后刷新页面上的数据。 */
export function useAction() {
  const { mutate, isPending } = useMutation({ mutationFn: (work: () => Promise<unknown>) => work() })
  return { run: (work: () => Promise<unknown>) => mutate(work), isPending }
}
