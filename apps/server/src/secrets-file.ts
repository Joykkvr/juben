import { open, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { putAt } from '@juben/shell/backup'
import { z } from 'zod'
import { ApiError } from './errors.ts'
import { Queue } from './queue.ts'

const contentSchema = z.record(z.string(), z.unknown())

/** 放密钥的文件。不进数据库，所以也不进备份。每个功能占一项，存一项的时候，别的原样留着。 */
export class SecretsFile {
  private readonly file: string
  /** 存完一项再存下一项，才不会互相冲掉。 */
  private readonly writing = new Queue()

  constructor(dataDir: string) {
    this.file = join(dataDir, 'secrets.json')
  }

  /** 没填过、文件坏了，或者格式不对，都返回 null。 */
  async read<T>(name: string, schema: z.ZodType<T>): Promise<T | null> {
    const all: Record<string, unknown> = await this.load().catch(() => ({}))
    return schema.safeParse(all[name]).data ?? null
  }

  /** null 表示去掉这一项。 */
  write(name: string, secret: object | null): Promise<void> {
    return this.writing.add(async () => {
      const all = { ...(await this.load()) }
      if (secret) all[name] = secret
      else delete all[name]
      await this.save(all)
    })
  }

  /** 文件坏了就当作是空的。读不了（比如没有权限）要报错，不然一存就把别的密钥冲掉了。 */
  private async load(): Promise<Record<string, unknown>> {
    const text = await readFile(this.file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return ''
      console.error('[读放密钥的文件]', error)
      const advice = '请在主机那台电脑上改好它的权限，或者删掉它，再把密钥都重新填一遍'
      throw new ApiError('invalid', `主机读不了放密钥的文件 ${this.file}，所以没有保存。${advice}`)
    })
    try {
      return contentSchema.parse(JSON.parse(text))
    } catch {
      return {}
    }
  }

  /** 先写在旁边再换过来，断电也不会剩半个文件。只有主机这个系统账号能读写。 */
  private async save(content: Record<string, unknown>): Promise<void> {
    const part = `${this.file}.part`
    await rm(part, { force: true })
    const file = await open(part, 'wx', 0o600)
    try {
      await file.writeFile(JSON.stringify(content))
      await file.sync()
    } finally {
      await file.close()
    }
    await putAt(part, this.file)
  }
}
