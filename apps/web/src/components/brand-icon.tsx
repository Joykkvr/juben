import { ServerStack01Icon } from '@hugeicons/core-free-icons'
import { presetOf } from '@juben/contract'
import { cn } from '@/lib/cn.ts'
import { useIsDark, usePreferences } from '@/lib/preferences.ts'
import { Icon } from './ui/icon.tsx'

const load = (files: Record<string, unknown>) =>
  new Map(Object.entries(files).map(([path, url]) => [/([^/]+)\.svg$/.exec(path)![1]!, url as string]))
const MONO = load(import.meta.glob('../brands/mono/*.svg', { eager: true, query: '?url', import: 'default' }))
const COLOR = load(import.meta.glob('../brands/color/*.svg', { eager: true, query: '?url', import: 'default' }))
/** 彩色的那个是白的，浅色界面里看不见。 */
const TOO_LIGHT = 'openrouter'

interface BrandIconProps {
  /** 接口地址，看地址认得出是哪一家。 */
  url: string
  /** 认不出来时，显示名字的第一个字。 */
  name: string
  className?: string
}

/** 供应商的图标，放在一个小方块里。 */
export function BrandIcon({ url, name, className }: BrandIconProps) {
  const isColor = usePreferences((state) => state.brandIcons === 'color')
  const isDark = useIsDark()
  const preset = presetOf(url)
  const id = preset?.id ?? ''
  const color = isColor && (isDark || id !== TOO_LIGHT) ? COLOR.get(id) : undefined
  const mono = MONO.get(id)
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-md bg-secondary text-sm font-medium',
        className,
      )}
    >
      {color ? (
        <img src={color} alt="" draggable={false} className="size-5" />
      ) : mono ? (
        <span className="size-5 bg-current" style={{ mask: `url("${mono}") center / contain no-repeat` }} />
      ) : preset?.kind === 'team' ? (
        <Icon icon={ServerStack01Icon} size={20} />
      ) : (
        [...name.trim()][0]?.toUpperCase()
      )}
    </span>
  )
}
