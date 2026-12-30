import { z } from 'zod'
import { idSchema, timeSchema } from './common.ts'

/** 能接进来的 Agent 应用，按页面上的顺序。 */
export const AGENT_APPS = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  trae: 'TRAE',
  workbuddy: 'WorkBuddy',
} as const
export const agentAppSchema = z.enum(Object.keys(AGENT_APPS) as (keyof typeof AGENT_APPS)[])
export type AgentApp = z.infer<typeof agentAppSchema>

/** Agent 能用的工具，和主机登记的一一对应。 */
export const AGENT_TOOLS = ['list_projects', 'list_scripts', 'read_script', 'create_script', 'edit_script'] as const
export type AgentTool = (typeof AGENT_TOOLS)[number]

/** 主机那台电脑上的 Agent 能不能读写剧本，怎么接。 */
export const agentSchema = z.object({
  /** 页面是不是开在主机那台电脑上。不是的话，只看得到开没开，也不能改。 */
  isHere: z.boolean(),
  isOn: z.boolean(),
  /** 是谁打开的，Agent 改的都算这个人的。关着时为 null。 */
  by: z.string().nullable(),
  /** 只让读写哪几个项目。null 是全部。 */
  projects: z.array(idSchema).nullable(),
  /** 关着时是空的。 */
  apps: z.array(
    z.object({
      id: agentAppSchema,
      /** 最近一次来读写是什么时候。主机重新启动以后重新算。 */
      seenAt: timeSchema.nullable(),
      /** 要复制过去的命令或者配置，里面有钥匙。 */
      snippet: z.string(),
      /** Plume 能替它写好的配置文件，位置像「~/.codex/config.toml」。只能自己粘贴的是 null。 */
      config: z.object({ path: z.string(), isWritten: z.boolean() }).nullable(),
    }),
  ),
})
export type AgentState = z.infer<typeof agentSchema>
