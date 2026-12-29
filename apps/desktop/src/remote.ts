import { DEFAULT_PORT } from '@juben/shell'

const HEALTH_TIMEOUT_MS = 5000

/** 主机的地址，例如 http://192.168.1.10:5190。可以只写 IP，也可以贴整个链接。不像地址就返回 null。 */
export function findAddress(text: string): string | null {
  const match = /^\s*(?:http:\/\/)?([\w-]+(?:\.[\w-]+)*)(?::(\d{1,5}))?(?:[/?#]\S*)?\s*$/i.exec(text)
  return match && `http://${match[1]}:${match[2] ?? DEFAULT_PORT}`
}

/** 问这个地址上的主机是哪一台。连不上、不是 Plume 时抛出原因。 */
export async function askHostId(url: string): Promise<string> {
  const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) }).catch(() => null)
  if (!response) throw new Error('主机可能没开机、Plume 没打开，或者和这台电脑不在同一个网络里。')
  const health = (await response.json().catch(() => null)) as { hostId?: unknown } | null
  if (typeof health?.hostId !== 'string') throw new Error('这个地址上不是 Plume 的主机。')
  return health.hostId
}
