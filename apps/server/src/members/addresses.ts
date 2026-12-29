import { networkInterfaces } from 'node:os'

const PRIVATE = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/

/** 同事能访问到的内网地址。连着多个网络时会有好几个，常见的内网网段排前面。 */
export function lanAddresses(): string[] {
  const all = Object.values(networkInterfaces()).flatMap((list) => list ?? [])
  const usable = all.filter((item) => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
  return [...new Set(usable.map((item) => item.address))].sort(
    (a, b) => Number(PRIVATE.test(b)) - Number(PRIVATE.test(a)),
  )
}

export const lanUrls = (port: number): string[] => lanAddresses().map((address) => `http://${address}:${port}`)
