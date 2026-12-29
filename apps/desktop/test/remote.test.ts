import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { askHostId, findAddress } from '../src/remote.ts'

it('地址可以只写 IP，也可以贴整个链接', () => {
  expect(findAddress(' 192.168.1.10 ')).toBe('http://192.168.1.10:5190')
  expect(findAddress('192.168.1.10:6000')).toBe('http://192.168.1.10:6000')
  expect(findAddress('http://studio-mac.local:5190/join#abc')).toBe('http://studio-mac.local:5190')
  for (const wrong of ['', '主机', 'https://example.com', 'a b', 'file:///etc/passwd', '192.168.1.10:99:1']) {
    expect(findAddress(wrong)).toBeNull()
  }
})

it('认出主机；连不上、不是 Plume 时说明原因', async () => {
  const server = createServer(({ url }, response) =>
    response.end(url === '/health' ? JSON.stringify({ hostId: 'abc', teamName: null, version: '1.0.0' }) : ''),
  )
  const other = createServer((_request, response) => response.end('<html></html>'))
  const open = async (it: typeof server) => {
    await new Promise<void>((done) => it.listen(0, '127.0.0.1', done))
    return `http://127.0.0.1:${(it.address() as AddressInfo).port}`
  }
  const [url, otherUrl] = [await open(server), await open(other)]
  expect(await askHostId(url)).toBe('abc')
  await expect(askHostId(otherUrl)).rejects.toThrow('不是 Plume 的主机')
  server.closeAllConnections()
  server.close()
  other.closeAllConnections()
  other.close()
  await expect(askHostId(url)).rejects.toThrow('主机可能没开机')
})
