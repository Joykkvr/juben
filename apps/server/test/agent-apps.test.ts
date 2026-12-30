import { lstatSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { api } from '@juben/contract'
import type { AgentApp } from '@juben/contract'
import { parse } from 'smol-toml'
import { describe, expect, it } from 'vitest'
import { AgentApps } from '../src/agent/apps.ts'
import { turnOn } from './agent.ts'
import { startTeam } from './harness.ts'
import { temporaryDirectory } from './temporary.ts'

const DOOR = { port: 5190, key: 'k1' }
const FILES = { codex: ['.codex', 'config.toml'], cursor: ['.cursor', 'mcp.json'] } as const
type Written = keyof typeof FILES

/** 装好了这个应用的一台电脑，配置文件里已经有这些字。 */
function installed(app: Written, text?: string) {
  const home = temporaryDirectory()
  const [folder, file] = FILES[app]
  const path = join(home, folder, file)
  mkdirSync(join(home, folder))
  if (text !== undefined) writeFileSync(path, text)
  const apps = new AgentApps(home)
  return {
    path,
    folder: join(home, folder),
    read: () => readFileSync(path, 'utf8'),
    connect: (door = DOOR) => apps.connect(app, door),
    isWritten: async (door = DOOR) => (await apps.about(app, door)).config!.isWritten,
  }
}

const OLD = `[mcp_servers.plume]
url = "http://127.0.0.1:1/mcp/codex"
tool_timeout_sec = 30

[mcp_servers.plume.http_headers]
Authorization = "Bearer 旧的"
X-Team = "青禾"
`

describe('Codex', () => {
  it('没装的不替用户建文件夹，说清楚怎么办', async () => {
    const home = temporaryDirectory()
    const connecting = new AgentApps(home).connect('codex', DOOR)
    await expect(connecting).rejects.toThrow('没找到 Codex（~/.codex），请先安装，打开一次再来')
    expect(readdirSync(home)).toEqual([])
  })

  it('没有配置文件就新建一个，只有自己能看', async () => {
    const { path, folder, read, connect, isWritten } = installed('codex')
    expect(await isWritten()).toBe(false)
    await connect()
    expect(parse(read())).toEqual({
      mcp_servers: {
        plume: { url: 'http://127.0.0.1:5190/mcp/codex', http_headers: { Authorization: 'Bearer k1' } },
      },
    })
    expect(await isWritten()).toBe(true)
    // 换了钥匙或者端口，就不算写好了。
    expect(await isWritten({ port: 5190, key: 'k2' })).toBe(false)
    expect(await isWritten({ port: 5191, key: 'k1' })).toBe(false)
    expect(readdirSync(folder)).toEqual(['config.toml'])
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600)
  })

  it.each([
    ['最后没有换行', 'model = "gpt"'],
    ['有注释和别的服务器', '# 我的设置\nmodel = "gpt"\n\n[mcp_servers.github]\ncommand = "gh" # 别动\n'],
    ['Windows 的换行', 'model = "gpt"\r\n\r\n[mcp_servers.github]\r\ncommand = "gh"\r\n'],
  ])('加在最后，原来的一个字都不动：%s', async (_name, text) => {
    const { read, connect, isWritten, folder } = installed('codex', text)
    await connect()
    expect(read().startsWith(text)).toBe(true)
    expect(await isWritten()).toBe(true)
    expect(readFileSync(join(folder, 'config.toml.plume-backup'), 'utf8')).toBe(text)
    const once = read()
    await connect()
    expect(read()).toBe(once)
  })

  it('已经有旧的，原地换掉；用户在这一条里另外加的、下一段上面的注释都留着', async () => {
    const [before, after] = ['# 开头\nmodel = "gpt"\n\n', '\n# 我的 GitHub\n[mcp_servers.github]\ncommand = "gh"\n']
    const { read, connect } = installed('codex', before + OLD + after)
    await connect()
    expect(read().startsWith(`${before}[mcp_servers.plume]\n`)).toBe(true)
    expect(read().endsWith(after)).toBe(true)
    expect(parse(read())).toEqual({
      model: 'gpt',
      mcp_servers: {
        plume: {
          url: 'http://127.0.0.1:5190/mcp/codex',
          tool_timeout_sec: 30,
          http_headers: { Authorization: 'Bearer k1', 'X-Team': '青禾' },
        },
        github: { command: 'gh' },
      },
    })
  })

  it.each([
    ['写错了的', 'model = "gpt\n', '读不懂'],
    ['写成一行的', 'mcp_servers = { github = { command = "gh" } }\n', '没办法只改'],
    ['一行写在别的段里的', '[mcp_servers]\nplume = { url = "http://127.0.0.1:1" }\n', '没办法只改'],
    ['字里面有一样的几行', `notes = """\n${OLD}"""\n`, '没办法只改'],
  ])('%s，宁可不改', async (_name, text, reason) => {
    const { read, connect, folder } = installed('codex', text)
    await expect(connect()).rejects.toThrow(reason)
    await expect(connect()).rejects.toThrow('复制配置')
    expect(read()).toBe(text)
    expect(readdirSync(folder)).toEqual(['config.toml'])
  })

  it.skipIf(process.platform === 'win32')(
    '配置文件是个链接时，改它指着的那个，权限不变；没有权限就说清楚',
    async () => {
      const { path, connect, folder } = installed('codex')
      const real = join(folder, 'dotfiles.toml')
      writeFileSync(real, 'model = "gpt"\n', { mode: 0o640 })
      symlinkSync(real, path)
      await connect()
      expect(lstatSync(path).isSymbolicLink()).toBe(true)
      expect(readFileSync(real, 'utf8')).toContain('[mcp_servers.plume]')
      expect(statSync(real).mode & 0o777).toBe(0o640)
    },
  )
})

describe('Cursor', () => {
  it('没有文件就新建；空文件也行', async () => {
    for (const text of [undefined, '']) {
      const { read, connect, isWritten } = installed('cursor', text)
      await connect()
      expect(JSON.parse(read())).toEqual({
        mcpServers: { plume: { url: 'http://127.0.0.1:5190/mcp/cursor', headers: { Authorization: 'Bearer k1' } } },
      })
      expect(await isWritten()).toBe(true)
    }
  })

  it('别的服务器、别的设置、缩进都不变', async () => {
    const text = `${JSON.stringify({ other: 1, mcpServers: { github: { command: 'gh', args: ['x'] } } }, null, '\t')}\n`
    const { read, connect } = installed('cursor', text)
    await connect()
    const { other, mcpServers } = JSON.parse(read()) as { other: number; mcpServers: Record<string, unknown> }
    expect(other).toBe(1)
    expect(mcpServers.github).toEqual({ command: 'gh', args: ['x'] })
    expect(read()).toContain('\n\t\t"plume": {')
  })

  it('读不懂的不改', async () => {
    for (const text of ['{ // 注释\n}', '[]', '"x"']) {
      const { read, connect } = installed('cursor', text)
      await expect(connect()).rejects.toThrow('读不懂')
      expect(read()).toBe(text)
    }
  })
})

it('别的应用只能自己粘贴', async () => {
  const apps = new AgentApps(temporaryDirectory())
  for (const app of ['claude-code', 'trae', 'workbuddy'] satisfies AgentApp[]) {
    expect((await apps.about(app, DOOR)).config).toBeNull()
    await expect(apps.connect(app, DOOR)).rejects.toThrow('要自己粘贴')
  }
  const { snippet } = await apps.about('workbuddy', DOOR)
  expect(JSON.parse(snippet)).toMatchObject({ mcpServers: { plume: { type: 'http' } } })
})

it('在页面上点一下就写好，关着的时候不能写', async () => {
  const homeDir = temporaryDirectory()
  mkdirSync(join(homeDir, '.codex'))
  const { owner, port } = await startTeam({ homeDir })
  const params = { app: 'codex' } as const
  await expect(owner.call(api.connectAgentApp, { params })).rejects.toThrow('要先打开')
  const key = await turnOn(owner)
  const config = { path: '~/.codex/config.toml', isWritten: false }
  const codexIn = ({ apps }: { apps: { id: string }[] }) => apps.find(({ id }) => id === 'codex')
  expect(codexIn(await owner.call(api.agent))).toMatchObject({ config })
  const done = await owner.call(api.connectAgentApp, { params })
  expect(codexIn(done)).toMatchObject({ config: { ...config, isWritten: true } })
  const text = readFileSync(join(homeDir, '.codex', 'config.toml'), 'utf8')
  expect(text).toContain(`http://127.0.0.1:${port}/mcp/codex`)
  expect(text).toContain(key)
  // 复制的和写进去的是一样的。
  expect(codexIn(done)).toMatchObject({ snippet: text.trimEnd() })
})
