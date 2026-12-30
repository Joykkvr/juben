import type { AgentApp } from '@juben/contract'
import { z } from 'zod'
import { newSecret, sameSecret } from '../auth/secrets.ts'
import type { User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { Queue } from '../queue.ts'
import type { SecretsFile } from '../secrets-file.ts'
import { readSetting, SETTINGS, writeSetting } from '../services.ts'

const secretSchema = z.object({ key: z.string().min(1) })
const projectsSchema = z.array(z.string()).nullable()

/** 拿着钥匙进来的是哪个应用，算谁改的，能碰哪几个项目（null 是全部）。 */
export interface AgentAccess {
  app: AgentApp
  user: User
  projects: string[] | null
}

/** 让主机这台电脑上的 Agent 读写剧本：开没开，谁开的，能碰哪几个项目，钥匙是什么。 */
export class AgentConnection {
  private readonly db: Db
  private readonly secrets: SecretsFile
  /** 每个应用最近一次来是什么时候。 */
  private readonly seen = new Map<AgentApp, Date>()
  private readonly saving = new Queue()

  constructor({ db, secrets }: { db: Db; secrets: SecretsFile }) {
    this.db = db
    this.secrets = secrets
  }

  /** 开着时，是谁打开的，钥匙是什么。这个人停用了，或者钥匙丢了，都算关着。 */
  async current(): Promise<{ user: User; key: string } | null> {
    const id = await readSetting(this.db, SETTINGS.agentOwner)
    if (!id) return null
    const [user, secret] = await Promise.all([
      this.db.user.findFirst({ where: { id, disabledAt: null } }),
      this.secret(),
    ])
    return user && secret && { user, key: secret.key }
  }

  /** 关了再打开还是同一把钥匙，各个应用里填好的不用改。 */
  turnOn(user: User): Promise<void> {
    return this.saving.add(async () => {
      if (!(await this.secret())) await this.secrets.write('agent', { key: newSecret() })
      await writeSetting(this.db, SETTINGS.agentOwner, user.id)
    })
  }

  turnOff(): Promise<void> {
    return this.saving.add(() => writeSetting(this.db, SETTINGS.agentOwner, ''))
  }

  /** 能读写哪几个项目，null 是全部。 */
  async projects(): Promise<string[] | null> {
    return projectsSchema.parse(JSON.parse((await readSetting(this.db, SETTINGS.agentProjects)) ?? 'null'))
  }

  limitTo(projects: string[] | null): Promise<void> {
    return writeSetting(this.db, SETTINGS.agentProjects, JSON.stringify(projects))
  }

  /** 关着，或者钥匙不对，返回 null。 */
  async admit(app: AgentApp, key: string): Promise<AgentAccess | null> {
    const [current, projects] = await Promise.all([this.current(), this.projects()])
    if (!current || !sameSecret(key, current.key)) return null
    this.seen.set(app, new Date())
    return { app, user: current.user, projects }
  }

  /** 主机启动以后还没来过，返回 null。 */
  seenAt(app: AgentApp): Date | null {
    return this.seen.get(app) ?? null
  }

  private secret() {
    return this.secrets.read('agent', secretSchema)
  }
}
