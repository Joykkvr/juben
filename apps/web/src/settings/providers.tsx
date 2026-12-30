import { Add01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { api, presetOf } from '@juben/contract'
import type { Provider } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'wouter'
import { BrandIcon } from '@/components/brand-icon.tsx'
import { ListState } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Hint } from '@/components/ui/hint.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { SearchInput } from '@/components/ui/search-input.tsx'
import { Switch } from '@/components/ui/switch.tsx'
import { call, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatMoment } from '@/lib/format.ts'
import { ADD_PROVIDER_HREF, PROVIDERS_HREF } from '@/lib/hrefs.ts'
import { SettingsLayout } from './layout.tsx'
import { ProviderDialog } from './provider-dialog.tsx'

export const useProviders = () => useQuery({ queryKey: ['ai', 'providers'], queryFn: () => call(api.providers) })

/** 名字、网址里有没有要找的字。 */
export const isFound = (typed: string, ...texts: string[]) =>
  texts.some((text) => text.toLocaleLowerCase().includes(typed.trim().toLocaleLowerCase()))

/** 管理员在这里填文字 AI 的接口，可以填好几家。排法和 Atelier 的一样。 */
export function ProvidersPage() {
  const providers = useProviders()
  const [typed, setTyped] = useState('')
  /** 正在改哪一家。 */
  const [editing, setEditing] = useState<string | null>(null)
  const all = providers.data ?? []
  const found = all.filter(({ name, url }) => isFound(typed, name, url, presetOf(url)?.name ?? ''))
  const on = found.filter(({ isOn }) => isOn)
  const off = found.filter(({ isOn }) => !isOn)
  const open = all.find(({ id }) => id === editing)
  return (
    <SettingsLayout
      href={PROVIDERS_HREF}
      actions={
        <>
          {all.length > 0 && (
            <SearchInput
              aria-label="查找供应商"
              placeholder="查找供应商"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
          <Button asChild>
            <Link href={ADD_PROVIDER_HREF}>
              <Icon icon={Add01Icon} />
              添加供应商
            </Link>
          </Button>
        </>
      }
    >
      <ListState
        query={providers}
        isEmpty={all.length === 0}
        empty="还没有供应商。加一家文字 AI 接口，编辑打开剧本就能看到「AI 写分镜」。"
      >
        <div className="space-y-4">
          {found.length === 0 && <p className="text-sm text-muted-foreground">没有找到「{typed.trim()}」。</p>}
          {on.length > 0 && <Rows providers={on} onEdit={setEditing} />}
          {off.length > 0 && (
            <details className="group">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-2 text-sm text-muted-foreground">
                <span className="transition-transform group-open:rotate-90">
                  <Icon icon={ArrowRight01Icon} />
                </span>
                已关闭的供应商 {off.length}
              </summary>
              <div className="mt-3">
                <Rows providers={off} onEdit={setEditing} />
              </div>
            </details>
          )}
          <p className="text-xs text-subtle-foreground">密钥只存在主机上，谁都看不到，也不进备份。</p>
        </div>
      </ListState>
      {open && <ProviderDialog provider={open} onClose={() => setEditing(null)} />}
    </SettingsLayout>
  )
}

interface RowsProps {
  providers: Provider[]
  onEdit: (id: string) => void
}

const Rows = ({ providers, onEdit }: RowsProps) => (
  <ul className="divide-y overflow-hidden rounded-xl border bg-card">
    {providers.map((provider) => (
      <ProviderRow key={provider.id} provider={provider} onEdit={() => onEdit(provider.id)} />
    ))}
  </ul>
)

const DAY_MS = 86_400_000
const IDLE_DAYS = 30

/** 现在怎么样，和旁边圆点的颜色。 */
function stateOf({ isOn, hasKey, fault, lastUsedAt }: Provider): [string, string] {
  if (!isOn) return ['已停用', 'text-muted-foreground']
  if (!hasKey) return ['没有密钥', 'text-destructive']
  if (fault) return [fault.kind === 'balance' ? '欠费' : '密钥不对', 'text-destructive']
  if (!lastUsedAt) return ['未用过', 'text-muted-foreground']
  const days = Math.floor((Date.now() - Date.parse(lastUsedAt)) / DAY_MS)
  return days > IDLE_DAYS ? [`${days} 天未用`, 'text-muted-foreground'] : ['正常', 'text-success']
}

function ProviderRow({ provider, onEdit }: { provider: Provider; onEdit: () => void }) {
  const { id, name, url, isOn, models, lastUsedAt, fault } = provider
  const { run, isPending } = useAction()
  const [state, tone] = stateOf(provider)
  const kind = presetOf(url)?.name ?? '自定义'
  return (
    <li className={cn('flex flex-wrap items-center gap-3.5 px-4 py-3.5 hover:bg-secondary/30', !isOn && 'opacity-60')}>
      <BrandIcon url={url} name={name} />
      <button type="button" aria-label={`编辑 ${name}`} onClick={onEdit} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="mt-1 block truncate text-xs text-muted-foreground" title={url}>
          {[...(kind === name ? [] : [kind]), new URL(url).host, `${models.length} 个模型`].join(' · ')}
        </span>
      </button>
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground max-sm:order-last max-sm:w-full max-sm:pl-12.5">
        <Hint text={fault?.reason}>
          <span tabIndex={fault ? 0 : undefined} className="flex items-center gap-1.5 px-2.5 py-1 whitespace-nowrap">
            <span aria-hidden className={cn('size-1.5 rounded-full bg-current', tone)} />
            {state}
          </span>
        </Hint>
        <span className="text-right whitespace-nowrap sm:w-28">{lastUsedAt ? formatMoment(lastUsedAt) : '—'}</span>
      </div>
      <Switch
        size="sm"
        aria-label={`启用 ${name}`}
        checked={isOn}
        disabled={isPending}
        onCheckedChange={(isOn) => run(() => call(api.updateProvider, { params: { id }, body: { isOn } }))}
      />
      <button
        type="button"
        aria-label={`打开 ${name}`}
        onClick={onEdit}
        className="rounded-md p-1 text-muted-foreground hover:text-foreground"
      >
        <Icon icon={ArrowRight01Icon} />
      </button>
    </li>
  )
}
