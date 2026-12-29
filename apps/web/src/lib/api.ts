import { api, createClient, RequestError, sendChecked } from '@juben/contract'
import type { Me } from '@juben/contract'
import { MutationCache, QueryCache, QueryClient, useMutation, useQuery } from '@tanstack/react-query'
import type { QueryKey } from '@tanstack/react-query'
import { toast } from 'sonner'

const send = (path: string, init: RequestInit) => fetch(path, init)
/** 网络断了但没报错时，请求会一直等着。超过这么久就算连不上，不然按钮一直不能再点。上传图片可能要更久，不限。 */
const PATIENCE_MS = 15_000
export const call = createClient((path, init) => send(path, { ...init, signal: AbortSignal.timeout(PATIENCE_MS) }))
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
      // 主机在内网，常常就是这台电脑。系统说没有网络时也照样能用，不能等它。
      networkMode: 'always',
      refetchOnReconnect: true,
      retry: (count, error) => error instanceof RequestError && error.code === 'offline' && count < 2,
    },
    mutations: { networkMode: 'always', onSuccess: () => refresh() },
  },
})

/**
 * 重新读一遍，不写 key 就是全部。
 * 某一份第一次还没读完时，请求库会接着等那次的结果，里面没有刚发生的变化，所以先停掉它。
 */
export async function refresh(queryKey: QueryKey = []): Promise<void> {
  await queryClient.cancelQueries({ queryKey })
  await queryClient.invalidateQueries({ queryKey })
}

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
