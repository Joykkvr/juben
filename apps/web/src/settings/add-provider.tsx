import { Add01Icon } from '@hugeicons/core-free-icons'
import { PRESETS, presetOf } from '@juben/contract'
import type { Preset, PresetKind } from '@juben/contract'
import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import { BrandIcon } from '@/components/brand-icon.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { SearchInput } from '@/components/ui/search-input.tsx'
import { PROVIDERS_HREF } from '@/lib/hrefs.ts'
import { SettingsLayout } from './layout.tsx'
import { ProviderDialog } from './provider-dialog.tsx'
import { isFound, useProviders } from './providers.tsx'

const GROUPS: { kind: PresetKind; label: string; note: string }[] = [
  { kind: 'vendor', label: '供应商', note: '有自己的模型' },
  { kind: 'relay', label: '中转', note: '一个密钥，多家模型' },
  { kind: 'team', label: '团队', note: '公司里别的电脑上的 Atelier' },
]
const KIND_LABELS: Record<PresetKind, string> = { vendor: '供应商', relay: '中转', team: '网关' }

/** 都不是上面几家时，什么都自己填。 */
const CUSTOM: Preset = { id: 'custom', name: '', kind: 'vendor', url: '', keyUrl: null, models: [] }

/** 先选是哪一家，再填密钥。 */
export function AddProviderPage() {
  const [, navigate] = useLocation()
  const { data: providers = [] } = useProviders()
  const [typed, setTyped] = useState('')
  const [picked, setPicked] = useState<Preset | null>(null)
  const added = new Set(providers.map(({ url }) => presetOf(url)?.id))
  const found = PRESETS.filter(({ id, name, url }) => isFound(typed, id, name, url))
  return (
    <SettingsLayout
      href={PROVIDERS_HREF}
      inner="添加"
      actions={
        <>
          <SearchInput
            aria-label="查找供应商"
            placeholder="查找供应商"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Button asChild variant="ghost">
            <Link href={PROVIDERS_HREF}>关闭</Link>
          </Button>
        </>
      }
    >
      {GROUPS.map(({ kind, label, note }) => {
        const presets = found.filter((preset) => preset.kind === kind)
        return (
          presets.length > 0 && (
            <section key={kind} aria-label={label} className="space-y-2.5">
              <h2 className="flex items-baseline gap-2 text-sm font-medium">
                {label}
                <span className="text-xs font-normal text-muted-foreground">{note}</span>
              </h2>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(220px,100%),1fr))] gap-2">
                {presets.map((preset) => (
                  <li key={preset.id}>
                    <button
                      type="button"
                      onClick={() => setPicked(preset)}
                      className="flex w-full items-center gap-3 rounded-lg border bg-card p-3 text-left hover:bg-secondary/50"
                    >
                      <BrandIcon
                        // 网关的地址每家公司不一样，这里只是为了认出图标。
                        url={preset.url || 'http://team/gateway/v1'}
                        name={preset.name}
                        className="size-8"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{preset.name}</span>
                        <span className="block text-xs text-muted-foreground">{KIND_LABELS[kind]}</span>
                      </span>
                      {added.has(preset.id) && (
                        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                          <span aria-hidden className="size-1.5 rounded-full bg-success" />
                          已添加
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        )
      })}
      {found.length === 0 && <p className="text-sm text-muted-foreground">没有找到「{typed.trim()}」，可以自己填。</p>}
      <Button variant="ghost" onClick={() => setPicked(CUSTOM)}>
        <Icon icon={Add01Icon} />
        自定义供应商
      </Button>
      {picked && (
        <ProviderDialog preset={picked} onClose={() => setPicked(null)} onAdded={() => navigate(PROVIDERS_HREF)} />
      )}
    </SettingsLayout>
  )
}
