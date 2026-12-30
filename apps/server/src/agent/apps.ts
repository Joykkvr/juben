import { copyFile, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { AGENT_APPS } from '@juben/contract'
import type { AgentApp } from '@juben/contract'
import { putAt } from '@juben/shell/backup'
import { parse, stringify } from 'smol-toml'
import { ApiError } from '../errors.ts'

type Table = Record<string, unknown>
const isTable = (value: unknown): value is Table => typeof value === 'object' && value !== null && !Array.isArray(value)
const tableIn = (table: unknown, name: string): Table => {
  const value = isTable(table) ? table[name] : undefined
  return isTable(value) ? value : {}
}

const HEADER = /^\s*\[/
const OWN_HEADER = /^\s*\[\s*mcp_servers\s*\.\s*plume\s*[.\]]/
const BLANK_OR_COMMENT = /^\s*(#|$)/

/** 把 Plume 的那几段换成新的，还放在原来的位置，没有就加在最后。别的一个字都不动。 */
function replaceToml(text: string, own: string): string {
  const kept: string[] = []
  let at = -1
  let isOwn = false
  /** Plume 那几段后面的空行和注释，可能是写给下一段的，留着。 */
  let trailing: string[] = []
  for (const line of text.split('\n')) {
    if (HEADER.test(line)) {
      isOwn = OWN_HEADER.test(line)
      if (!isOwn) kept.push(...trailing)
      else if (at < 0) at = kept.length
      trailing = []
    }
    if (!isOwn) kept.push(line)
    else if (BLANK_OR_COMMENT.test(line)) trailing.push(line)
    else trailing = []
  }
  kept.push(...trailing)
  if (at >= 0) return kept.toSpliced(at, 0, ...own.trimEnd().split('\n')).join('\n')
  const gap = text === '' || text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n'
  return text + gap + own
}

/** 一种配置文件：里面几处叫什么，怎么读，怎么写。 */
interface Format {
  /** 在用户文件夹里的位置。 */
  path: readonly [folder: string, file: string]
  servers: string
  headers: string
  parse: (text: string) => unknown
  print: (content: Table) => string
  /** content 是改好以后的全部内容，own 是只有 Plume 的那一份。 */
  replace: (text: string, content: Table, own: Table) => string
}

const printJson = (content: Table, indent: string | number = 2): string => `${JSON.stringify(content, null, indent)}\n`
const TOML: Omit<Format, 'path'> = {
  servers: 'mcp_servers',
  headers: 'http_headers',
  parse,
  print: stringify,
  replace: (text, _content, own) => replaceToml(text, stringify(own)),
}
const JSON_FILE: Omit<Format, 'path'> = {
  servers: 'mcpServers',
  headers: 'headers',
  parse: (text) => JSON.parse(text || '{}') as unknown,
  print: printJson,
  // 缩进和原来一样。
  replace: (text, content) => printJson(content, /^[ \t]+/m.exec(text)?.[0]),
}

/** Plume 能替它们写好配置文件的。别的只能自己粘贴。 */
const FILES: Partial<Record<AgentApp, Format>> = {
  codex: { ...TOML, path: ['.codex', 'config.toml'] },
  cursor: { ...JSON_FILE, path: ['.cursor', 'mcp.json'] },
}

/** 怎么连到主机：地址和钥匙。 */
export interface Door {
  port: number
  key: string
}
const urlOf = (app: AgentApp, { port }: Door): string => `http://127.0.0.1:${port}/mcp/${app}`
const headersOf = ({ key }: Door) => ({ Authorization: `Bearer ${key}` })

/** 要复制过去的命令或者配置。 */
function snippetFor(app: AgentApp, door: Door): string {
  const url = urlOf(app, door)
  if (app === 'claude-code') {
    return `claude mcp add --transport http -s user plume ${url} --header "Authorization: Bearer ${door.key}"`
  }
  const { servers, headers, print } = FILES[app] ?? JSON_FILE
  const type = app === 'workbuddy' ? { type: 'http' } : {}
  return print({ [servers]: { plume: { ...type, url, [headers]: headersOf(door) } } }).trimEnd()
}

/** 主机这台电脑上的 Claude Code、Codex 这些应用，怎么接到 Plume。 */
export class AgentApps {
  private readonly homeDir: string

  constructor(homeDir: string) {
    this.homeDir = homeDir
  }

  async about(app: AgentApp, door: Door) {
    const format = FILES[app]
    const config = format && { path: ['~', ...format.path].join('/'), isWritten: await this.isWritten(app, door) }
    return { snippet: snippetFor(app, door), config: config ?? null }
  }

  /** 把 Plume 的那一条写进它的配置文件。别的都不动，用户在这一条里另外加的也留着。 */
  async connect(app: AgentApp, door: Door): Promise<void> {
    const format = FILES[app]
    const name = AGENT_APPS[app]
    if (!format) throw new ApiError('invalid', `${name} 的配置要自己粘贴`)
    const byHand = '请用「复制配置」自己粘贴'
    const [folder, file] = format.path
    const isInstalled = await stat(join(this.homeDir, folder)).then(
      (found) => found.isDirectory(),
      () => false,
    )
    if (!isInstalled) throw new ApiError('not_found', `没找到 ${name}（~/${folder}），请先安装，打开一次再来`)

    const path = await realpath(join(this.homeDir, folder, file)).catch(() => join(this.homeDir, folder, file))
    try {
      const text = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      const before = this.parse(format, text ?? '')
      if (!before) {
        const advice = `先改好它，或者用「复制配置」自己粘贴`
        throw new ApiError('invalid', `${path} 里有写错的地方，Plume 读不懂，所以没有改。请${advice}`)
      }
      const old = tableIn(before[format.servers], 'plume')
      const headers = { ...tableIn(old, format.headers), ...headersOf(door) }
      const own = { ...old, url: urlOf(app, door), [format.headers]: headers }
      const content = { ...before, [format.servers]: { ...tableIn(before, format.servers), plume: own } }
      const after = format.replace(text ?? '', content, { [format.servers]: { plume: own } })
      // 改完再读一遍，除了 Plume 那一条，别的都得和原来一样，才敢写。
      if (!isDeepStrictEqual(this.parse(format, after), this.parse(format, format.print(content)))) {
        throw new ApiError('invalid', `没办法只改 ${path} 里 Plume 的那一条，所以没有改。${byHand}`)
      }
      if (text !== null) await copyFile(path, `${path}.plume-backup`)
      const part = `${path}.plume-part`
      // 里面有钥匙，新建的只给自己看。原来有的，权限不变。
      const mode = text === null ? 0o600 : (await stat(path)).mode
      await writeFile(part, after, { mode })
      await putAt(part, path)
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException
      if (error instanceof ApiError || !code) throw error
      throw new ApiError('invalid', `写不了 ${path}（${code}），所以没有改。${byHand}`)
    }
  }

  /** 配置文件里 Plume 的那一条，是不是现在的地址和钥匙。读不了、读不懂都算没写。 */
  private async isWritten(app: AgentApp, door: Door): Promise<boolean> {
    const format = FILES[app]!
    const text = await readFile(join(this.homeDir, ...format.path), 'utf8').catch(() => '')
    const { url, ...own } = tableIn(tableIn(this.parse(format, text), format.servers), 'plume')
    return url === urlOf(app, door) && tableIn(own, format.headers).Authorization === headersOf(door).Authorization
  }

  private parse(format: Format, text: string): Table | null {
    try {
      const content = format.parse(text)
      return isTable(content) ? content : null
    } catch {
      return null
    }
  }
}
