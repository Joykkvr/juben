import { ArrowLeft01Icon } from '@hugeicons/core-free-icons'
import { api, POLICY_LABELS } from '@juben/contract'
import type { ModelRoute, RoutePolicy } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'wouter'
import { ListState } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Picker } from '@/components/ui/picker.tsx'
import { call, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatMoment, formatPrice } from '@/lib/format.ts'
import { ADD_PROVIDER_HREF, ROUTES_HREF } from '@/lib/hrefs.ts'
import { SettingsLayout } from './layout.tsx'
import { useProviders } from './providers.tsx'

const POLICIES = (Object.keys(POLICY_LABELS) as RoutePolicy[]).map((key) => ({ key, label: POLICY_LABELS[key] }))
const FAULTS = { balance: '欠费', key: '密钥不对' }

/** 同一个模型有好几家能用时，先问谁，问不通换谁。排法和 Atelier 的一样。 */
export function RoutesPage() {
  const routes = useQuery({ queryKey: ['ai', 'routes'], queryFn: () => call(api.modelRoutes) })
  const providers = useProviders()
  const all = routes.data ?? []
  const shared = all.filter(({ members }) => members.length > 1)
  const single = all.filter(({ members }) => members.length === 1)
  const nameOf = (id: string) => providers.data?.find((provider) => provider.id === id)?.name ?? ''
  return (
    <SettingsLayout
      href={ROUTES_HREF}
      help="同一个模型有好几家供应商时，按这里的先后去问。问不通就换下一家，欠费的、密钥不对的先不用。"
    >
      <ListState query={routes} isEmpty={all.length === 0} empty="还没有能用的模型，先去加一家供应商。">
        <div className="space-y-5">
          <Faults routes={all} nameOf={nameOf} />
          {shared.length > 0 ? (
            <ul aria-label="路由列表" className="divide-y overflow-hidden rounded-xl border bg-card">
              {shared.map((route) => (
                <RouteRow key={route.key} route={route} nameOf={nameOf} />
              ))}
            </ul>
          ) : (
            <p className="text-sm leading-relaxed text-muted-foreground">
              现在每个模型都只有一家供应商，不用选先后。
              <Link href={ADD_PROVIDER_HREF} className="underline">
                再加一家
              </Link>
              有同样模型的，这家问不通时就会自动换过去。
            </p>
          )}
          {single.length > 0 && (
            <details className="rounded-xl border bg-card px-4 py-3">
              <summary className="cursor-pointer text-sm text-muted-foreground">
                只有一家供应商的模型 · {single.length}
              </summary>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
                {single.map(({ key, name, members }) => (
                  <li key={key}>
                    {name}
                    <span className="ml-2 text-xs">{nameOf(members[0]!.provider)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </ListState>
    </SettingsLayout>
  )
}

interface FaultsProps {
  routes: ModelRoute[]
  nameOf: (id: string) => string
}

/** 有欠费的、密钥不对的，最上面说一声。 */
function Faults({ routes, nameOf }: FaultsProps) {
  const { run, isPending } = useAction()
  const members = routes.flatMap(({ members }) => members.filter(({ fault }) => fault))
  if (members.length === 0) return null
  const kinds = new Map(members.map(({ provider, fault }) => [provider, fault!.kind]))
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2.5 rounded-md border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-sm"
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" />
      <span className="min-w-0 flex-1 wrap-anywhere">
        {[...kinds].map(([id, kind]) => `${nameOf(id)} ${FAULTS[kind]}`).join('、')}，已从 {members.length} 条路由摘除
      </span>
      <Button
        size="sm"
        disabled={isPending}
        onClick={() =>
          run(() => Promise.all([...kinds.keys()].map((id) => call(api.restoreProvider, { params: { id } }))))
        }
      >
        全部恢复
      </Button>
    </div>
  )
}

function RouteRow({ route, nameOf }: { route: ModelRoute; nameOf: (id: string) => string }) {
  const { key, name, policy, members, next } = route
  const { run, isPending } = useAction()
  const isInTurn = policy === 'round_robin'
  const update = (body: { policy?: RoutePolicy; order?: string[] }) =>
    run(() => call(api.updateModelRoute, { body: { key, ...body } }))
  const moveEarlier = (at: number) => {
    const order = members.map(({ provider }) => provider)
    order.splice(at - 1, 0, ...order.splice(at, 1))
    update({ order })
  }
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3.5">
      <div className="w-52 max-w-full min-w-0">
        <p className="text-sm font-medium wrap-anywhere">{name}</p>
        <p className="text-xs text-muted-foreground">{members.length} 家供应商</p>
      </div>
      <Picker
        isSmall
        aria-label={`${name} 的路由方式`}
        className="w-32"
        disabled={isPending}
        value={policy}
        options={POLICIES}
        onChange={(policy) => update({ policy: policy as RoutePolicy })}
      />
      <ol
        aria-label={`${name} 的供应商顺序`}
        className="flex w-full min-w-0 flex-wrap items-center gap-1.5 md:w-auto md:min-w-56 md:flex-1"
      >
        {members.map(({ provider, price, fault }, at) => {
          const isFirst = !isInTurn && provider === next
          const label = nameOf(provider)
          return (
            <li key={provider} className="flex max-w-full items-center gap-1.5">
              {at > 0 && (
                <span aria-hidden className="text-subtle-foreground">
                  {isInTurn ? '·' : '→'}
                </span>
              )}
              <span
                className={cn(
                  'flex min-w-0 flex-wrap items-center gap-2 rounded-md border py-1 pr-1.5 pl-1',
                  isFirst && 'border-primary/45 bg-primary/10',
                  fault && 'opacity-75',
                )}
              >
                {policy === 'order' && (
                  <span
                    className={cn(
                      'flex size-5 items-center justify-center rounded text-xs tabular-nums',
                      isFirst ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground',
                    )}
                  >
                    {at + 1}
                  </span>
                )}
                {policy === 'cheap' && (
                  <span className="pl-1 text-xs text-muted-foreground tabular-nums">
                    {price ? `${formatPrice(price.input)} / ${formatPrice(price.output)}` : '未计价'}
                  </span>
                )}
                <span className={cn('text-sm wrap-anywhere', isInTurn && 'pl-1')}>{label}</span>
                {fault && (
                  <span className="flex flex-wrap items-center gap-2 text-xs text-destructive" title={fault.reason}>
                    {FAULTS[fault.kind]}，已摘除 · {formatMoment(fault.at)}
                    <button
                      type="button"
                      aria-label={`恢复 ${label}`}
                      disabled={isPending}
                      onClick={() => run(() => call(api.restoreProvider, { params: { id: provider } }))}
                      className="rounded border px-2 py-0.5 text-foreground hover:bg-secondary disabled:opacity-50"
                    >
                      恢复
                    </button>
                  </span>
                )}
                {policy === 'order' && at > 0 && (
                  <button
                    type="button"
                    aria-label={`把 ${label} 提前`}
                    disabled={isPending}
                    onClick={() => moveEarlier(at)}
                    className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50"
                  >
                    <Icon icon={ArrowLeft01Icon} size={14} />
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ol>
      <span className="text-xs text-muted-foreground">
        {next ? `${isInTurn ? '下一次走' : '当前走'} ${nameOf(next)}` : '全部不可用'}
      </span>
    </li>
  )
}
