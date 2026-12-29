import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { startServer } from '../src/server.ts'
import { OWNER_KEY, upgradeKeys } from './harness.ts'
import { later, temporaryDirectory } from './temporary.ts'

it('页面每次都问主机有没有新版；带摘要的文件一直缓存，升级后没有了就是 404，不拿页面顶替', async () => {
  const webDir = temporaryDirectory()
  mkdirSync(join(webDir, 'assets'))
  writeFileSync(join(webDir, 'index.html'), '<title>剧本</title>')
  writeFileSync(join(webDir, 'icon.svg'), '<svg/>')
  writeFileSync(join(webDir, 'assets', 'index-new.js'), 'export {}')
  const server = await startServer({
    dataDir: temporaryDirectory(),
    port: 0,
    hostname: '127.0.0.1',
    ownerKey: OWNER_KEY,
    version: '1.0.0',
    webDir,
    upgradeKey: upgradeKeys.publicKey,
  })
  later(() => server.close())
  const get = async (path: string) => {
    const response = await fetch(`http://127.0.0.1:${server.port}${path}`)
    return [response.status, response.headers.get('cache-control'), await response.text()]
  }

  expect(await get('/')).toEqual([200, 'no-cache', '<title>剧本</title>'])
  expect(await get('/members')).toEqual([200, 'no-cache', '<title>剧本</title>'])
  expect(await get('/icon.svg')).toEqual([200, 'no-cache', '<svg/>'])
  expect(await get('/assets/index-new.js')).toEqual([200, 'public, max-age=31536000, immutable', 'export {}'])
  expect((await get('/assets/index-old.js')).slice(0, 2)).toEqual([404, null])
})
