import { ArrowRight01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { AGENT_APPS, AGENT_TOOLS, api } from '@juben/contract'
import type { AgentApp, AgentState, AgentTool } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { CopyButton } from '@/components/copy-button.tsx'
import { ListState } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Checkbox } from '@/components/ui/input.tsx'
import { Switch } from '@/components/ui/switch.tsx'
import { call, messageOf, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatMoment } from '@/lib/format.ts'
import { AGENT_HREF } from '@/lib/hrefs.ts'
import { SettingsLayout } from './layout.tsx'

/** 复制好的贴到哪里。能替它写好配置文件的不用说。 */
const PASTE_AT: Partial<Record<AgentApp, string>> = {
  'claude-code': '在终端运行',
  trae: '粘贴到 设置 › MCP › 手动添加',
  workbuddy: '粘贴到 连接器 › 自定义连接器',
}

const TOOLS: Record<AgentTool, string> = {
  list_projects: '看有哪些项目',
  list_scripts: '看有哪些剧本',
  read_script: '读剧本和评论',
  create_script: '新建剧本',
  edit_script: '改剧本和分镜',
}

/** 让主机那台电脑上的 Claude Code、Codex 这些应用直接读写剧本，排法和 Atelier 的一样。 */
export function AgentPage() {
  // 应用什么时候连上，只有主机知道，所以隔一会儿看一次。
  const agent = useQuery({ queryKey: ['agent'], queryFn: () => call(api.agent), refetchInterval: 5_000 })
  return (
    <SettingsLayout href={AGENT_HREF}>
      <ListState query={agent} isEmpty={false} empty={null}>
        {agent.data && <Connection {...agent.data} />}
      </ListState>
    </SettingsLayout>
  )
}

function statusOf({ isHere, isOn, by, apps }: AgentState): string {
  if (!isHere) return `${isOn ? '开着' : '关着'}。要到主机那台电脑上，打开这一页才能改`
  if (!isOn) return '打开后，这台电脑上的 Claude Code、Codex 就能直接读剧本、改分镜'
  return `${apps.filter(({ seenAt }) => seenAt).length} 个已连接，改的都算「${by}」的`
}

function Connection(state: AgentState) {
  const { isHere, isOn, projects, apps } = state
  const { run, isPending } = useAction()
  const update = (body: { isOn?: boolean; projects?: string[] | null }) => run(() => call(api.updateAgent, { body }))
  return (
    <div className="min-w-0 space-y-5">
      <section aria-label="Agent 状态" className="flex items-center gap-4 rounded-xl border bg-card p-5">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-sm font-semibold">允许本机 Agent 读写剧本</h2>
          <p role="status" className="text-xs text-muted-foreground">
            {statusOf(state)}
          </p>
        </div>
        <Switch
          aria-label="允许本机 Agent 读写剧本"
          checked={isOn}
          disabled={isPending || !isHere}
          onCheckedChange={(isOn) => update({ isOn })}
        />
      </section>
      {isHere && isOn && (
        <>
          <Scope projects={projects} isBusy={isPending} onChange={(projects) => update({ projects })} />
          <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {apps.map((app) => (
              <AppCard key={app.id} {...app} />
            ))}
          </div>
          <Tools />
        </>
      )}
    </div>
  )
}

interface ScopeProps {
  projects: AgentState['projects']
  isBusy: boolean
  onChange: (projects: string[] | null) => void
}

/** 能读写哪几个项目。 */
function Scope({ projects, isBusy, onChange }: ScopeProps) {
  const all = useQuery({ queryKey: ['projects'], queryFn: () => call(api.projects), enabled: projects !== null })
  return (
    <section aria-label="能读写的项目" className="space-y-3 rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-medium">允许访问全部项目</p>
          <p className="text-xs text-muted-foreground">关闭后只能读写勾中的项目</p>
        </div>
        <Switch
          aria-label="允许访问全部项目"
          checked={projects === null}
          disabled={isBusy}
          onCheckedChange={(isAll) => onChange(isAll ? null : [])}
        />
      </div>
      {projects && (
        <div className="rounded-lg border bg-secondary/35 p-3 text-xs">
          {all.data?.length ? (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {all.data.map(({ id, name }) => (
                <label key={id} className="flex min-w-0 cursor-pointer items-center gap-2">
                  <Checkbox
                    checked={projects.includes(id)}
                    disabled={isBusy}
                    // 回收站里的也可能勾过，留着，恢复以后还算数。
                    onChange={({ target }) =>
                      onChange(target.checked ? [...projects, id] : projects.filter((one) => one !== id))
                    }
                  />
                  <span className="truncate">{name}</span>
                </label>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground">
              {all.data ? '还没有项目' : all.isError ? '项目列表读取失败，刷新页面再试' : '正在读取项目列表…'}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

/** 一个应用：连上没有，配置怎么给它。 */
function AppCard({ id, seenAt, snippet, config }: AgentState['apps'][number]) {
  const name = AGENT_APPS[id]
  const writing = useAction({ isQuiet: true })
  const write = () =>
    writing.run(async () => {
      await call(api.connectAgentApp, { params: { app: id } })
      toast.success(`写好了，重新打开 ${name} 就能用`)
    })
  return (
    <section aria-label={name} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4.5">
      <div className="flex items-center gap-3">
        <h3 className="min-w-0 flex-1 text-sm font-medium">{name}</h3>
        <p className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span
            aria-hidden
            className={cn('size-1.5 shrink-0 rounded-full', seenAt ? 'bg-success' : 'bg-subtle-foreground')}
          />
          {seenAt ? `已连接 · ${formatMoment(seenAt)}` : '等待连接'}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {config ? <span className="font-mono wrap-anywhere">{config.path}</span> : PASTE_AT[id]}
        {config?.isWritten && (
          <span className="flex items-center gap-1">
            <Icon icon={Tick02Icon} size={14} />
            已写入
          </span>
        )}
      </div>
      {writing.error && (
        <p role="alert" className="text-xs text-destructive wrap-anywhere">
          {messageOf(writing.error)}
        </p>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        {config && !config.isWritten && (
          <Button size="sm" variant="primary" disabled={writing.isPending} onClick={write}>
            写入配置
          </Button>
        )}
        <CopyButton size="sm" text={snippet}>
          {id === 'claude-code' ? '复制命令' : '复制配置'}
        </CopyButton>
      </div>
    </section>
  )
}

function Tools() {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <section aria-label="可用工具" className="space-y-2.5">
      <h2>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
          className="-ml-2 gap-1 px-2 text-sm font-semibold"
        >
          <span aria-hidden className={cn('transition-transform', isOpen && 'rotate-90')}>
            <Icon icon={ArrowRight01Icon} />
          </span>
          可用工具 <span className="font-normal text-muted-foreground">{AGENT_TOOLS.length}</span>
        </Button>
      </h2>
      {isOpen && (
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {AGENT_TOOLS.map((name) => (
            <li key={name} className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5">
              <span className="font-mono">{name}</span>
              <span className="text-muted-foreground">{TOOLS[name]}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
