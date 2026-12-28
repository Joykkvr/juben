import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { newSecret } from './auth/secrets.ts'
import { startServer } from './server.ts'

const { values } = parseArgs({
  options: {
    data: { type: 'string', default: join(homedir(), 'juben') },
    port: { type: 'string', default: '5190' },
    'owner-key': { type: 'string', default: newSecret() },
  },
})
const root = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const { version } = JSON.parse(readFileSync(root('../../../package.json'), 'utf8')) as { version: string }

try {
  const server = await startServer({
    dataDir: values.data,
    port: Number(values.port),
    ownerKey: values['owner-key'],
    version,
    webDir: root('../../web/dist'),
  })
  console.log(`主机已启动，数据在 ${values.data}`)
  console.log(`在这台电脑上打开：http://127.0.0.1:${server.port}/owner#${values['owner-key']}`)
  console.log('同事加入：打开上面的链接后，在「成员」页生成邀请链接')

  let closing = false
  // 关掉终端窗口（Windows 上是命令行窗口）时收到的是 SIGHUP。
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      if (closing) return
      closing = true
      console.log('正在保存并退出……')
      void server.close().then(() => process.exit(0))
    })
  }
} catch (error) {
  const failure = error as NodeJS.ErrnoException
  console.error(
    failure.code === 'EADDRINUSE'
      ? `端口 ${values.port} 被别的程序占用了，请关掉它，或用 --port 换一个`
      : `主机启动失败：${failure.message}`,
  )
  process.exit(1)
}
