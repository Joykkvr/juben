import { Add01Icon, ArrowDown01Icon } from '@hugeicons/core-free-icons'
import * as Toggles from '@radix-ui/react-toggle-group'
import { newId } from '@juben/script'
import { useEffect, useId, useState } from 'react'
import type { CSSProperties } from 'react'
import { ask } from '@/components/ask.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Choices } from '@/components/ui/choices.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Input } from '@/components/ui/input.tsx'
import { DEFAULT_ACCENT, freeName, isFaint, isHex, isSame, isTaken, presetOf, themesOf } from '@/lib/accent.ts'
import type { Accent, AccentTheme } from '@/lib/accent.ts'
import { cn } from '@/lib/cn.ts'
import { accentOf, previewAccent, useIsDark, usePreferences } from '@/lib/preferences.ts'
import { Row, Section } from './section.tsx'

const MAX_OWN = 24
const MAX_NAME = 12

export function Appearance() {
  const { theme, brandIcons, accents } = usePreferences()
  const active = usePreferences(accentOf)
  const [isEditing, setEditing] = useState(false)
  /** 「新主题」弹窗里先填好的。 */
  const [creating, setCreating] = useState<AccentTheme | null>(null)
  const themes = themesOf(accents)
  const create = (base: string, colors: Accent) => setCreating({ ...colors, id: newId(), name: freeName(themes, base) })

  return (
    <Section id="appearance" title="外观">
      <Row label="模式">
        <Choices
          label="外观模式"
          value={theme}
          options={{ dark: '深色', light: '浅色', system: '跟随系统' }}
          onChange={(theme) => usePreferences.setState({ theme })}
        />
      </Row>
      <Row label="品牌图标">
        <Choices
          label="品牌图标"
          value={brandIcons}
          options={{ mono: '黑白', color: '彩色' }}
          onChange={(brandIcons) => usePreferences.setState({ brandIcons })}
        />
      </Row>
      <div className="space-y-3 px-4.5 py-3.5">
        <p className="text-sm">主题色</p>
        <Swatches
          themes={themes}
          active={active.id}
          onSelect={(accent) => usePreferences.setState({ accent })}
          onAdd={accents.filter(({ id }) => !presetOf(id)).length < MAX_OWN ? () => create('新主题', active) : null}
        />
      </div>
      <div>
        <button
          type="button"
          aria-expanded={isEditing}
          onClick={() => setEditing(!isEditing)}
          className="flex w-full items-center justify-between px-4.5 py-3.5 text-sm"
        >
          编辑主题
          <span className={cn('text-muted-foreground transition-transform', isEditing && 'rotate-180')}>
            <Icon icon={ArrowDown01Icon} />
          </span>
        </button>
        {isEditing && (
          // 换了一个主题，或者存好了，从头开始改。
          <Editor
            key={JSON.stringify(active)}
            saved={active}
            themes={themes}
            onSaveAs={(colors) => create(active.name, colors)}
          />
        )}
      </div>
      {creating && <Creator initial={creating} themes={themes} onClose={() => setCreating(null)} />}
    </Section>
  )
}

const TILE =
  'grid min-w-0 content-start justify-items-center gap-2 rounded-xl border border-transparent p-1.5 pb-2.5 text-xs'

interface SwatchesProps {
  themes: AccentTheme[]
  active: string
  onSelect: (id: string) => void
  /** 加得够多了，就不能再加。 */
  onAdd: (() => void) | null
}

const Swatches = ({ themes, active, onSelect, onAdd }: SwatchesProps) => (
  <Toggles.Root
    type="single"
    aria-label="主题色"
    value={active}
    onValueChange={(id) => id && onSelect(id)}
    className="grid grid-cols-4 gap-2 sm:grid-cols-7"
  >
    {themes.map(({ id, name, primary, brand2, brand3, brand4 }, i) => (
      <Toggles.Item
        key={id}
        value={id}
        aria-label={name}
        className={cn(TILE, 'accent-preset text-muted-foreground')}
        style={
          {
            '--preset-primary': primary,
            '--preset-2': brand2,
            '--preset-3': brand3,
            '--preset-4': brand4,
            '--i': i,
          } as CSSProperties
        }
      >
        <span className="accent-swatch aspect-square w-full rounded-lg" />
        <span className="w-full truncate">{name}</span>
      </Toggles.Item>
    ))}
    {onAdd && (
      <button
        type="button"
        aria-label="新增主题"
        onClick={onAdd}
        className={cn(TILE, 'text-muted-foreground hover:text-foreground')}
      >
        <span className="grid aspect-square w-full place-items-center rounded-lg border border-dashed border-input">
          <Icon icon={Add01Icon} size={20} />
        </span>
        新增
      </button>
    )}
  </Toggles.Root>
)

const COLORS: { key: keyof Accent; label: string; usage: string }[] = [
  { key: 'primary', label: '主色', usage: '当前选中、主操作' },
  { key: 'brand2', label: '副色 1', usage: '用量里的「剧本」' },
  { key: 'brand3', label: '副色 2', usage: '用量里的「选题」' },
  { key: 'brand4', label: '副色 3', usage: '用量排行' },
]

const Colors = ({ colors, onChange }: { colors: Accent; onChange: (colors: Accent) => void }) => (
  <div className="grid gap-3 sm:grid-cols-2 sm:gap-x-8">
    {COLORS.map(({ key, label, usage }) => (
      <Color
        // 从别处换了颜色，框里跟着变。正在打的时候不换。
        key={key}
        label={label}
        usage={usage}
        value={colors[key]}
        onChange={(value) => onChange({ ...colors, [key]: value })}
      />
    ))}
  </div>
)

interface ColorProps {
  label: string
  usage: string
  value: string
  onChange: (value: string) => void
}

function Color({ label, usage, value, onChange }: ColorProps) {
  const id = useId()
  /** 打到一半、还不是一个颜色的字。 */
  const [typing, setTyping] = useState<string | null>(null)
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm">
          {label}
        </label>
        <p className="text-xs text-muted-foreground">{usage}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <input
          type="color"
          aria-label={`${label}取色器`}
          value={value}
          onChange={(event) => {
            setTyping(null)
            onChange(event.target.value)
          }}
          className="size-8 cursor-pointer rounded-sm border border-input bg-transparent p-0.5"
        />
        <Input
          id={id}
          value={typing ?? value}
          maxLength={7}
          spellCheck={false}
          aria-invalid={typing !== null}
          onChange={({ target }) => {
            if (!isHex(target.value)) return setTyping(target.value)
            setTyping(null)
            onChange(target.value)
          }}
          className="w-24 font-mono"
        />
      </div>
    </div>
  )
}

/** 名字哪里不对。没有不对就是 null。 */
function faultOf(name: string, themes: AccentTheme[], except?: string): string | null {
  if (!name.trim()) return '请输入名称'
  return isTaken(themes, name, except) ? '名称已存在' : null
}

/** 换掉存着的这一个，没有就加上。改回和自带的一样时，就不用存。 */
const save = (theme: AccentTheme) =>
  usePreferences.setState(({ accents }) => {
    const preset = presetOf(theme.id)
    const isPlain = preset !== undefined && preset.name === theme.name && isSame(preset, theme)
    const others = accents.filter(({ id }) => id !== theme.id)
    const at = accents.findIndex(({ id }) => id === theme.id)
    return {
      accent: theme.id,
      accents: isPlain ? others : at < 0 ? [...accents, theme] : accents.with(at, theme),
    }
  })
/** 自己加的就没有了，自带的回到原样。 */
const drop = ({ id }: AccentTheme) =>
  usePreferences.setState(({ accent, accents }) => ({
    accent: presetOf(id) ? accent : DEFAULT_ACCENT,
    accents: accents.filter((theme) => theme.id !== id),
  }))

interface EditorProps {
  saved: AccentTheme
  themes: AccentTheme[]
  onSaveAs: (colors: Accent) => void
}

/** 改现在用的主题。改的时候整个页面先变给你看，保存才算。 */
function Editor({ saved, themes, onSaveAs }: EditorProps) {
  const id = useId()
  const isDark = useIsDark()
  const [draft, setDraft] = useState(saved)
  const isRecolored = !isSame(draft, saved)
  const isDirty = isRecolored || draft.name.trim() !== saved.name
  const fault = faultOf(draft.name, themes, saved.id)
  const preset = presetOf(saved.id)
  const isEdited = preset !== undefined && preset !== saved
  useEffect(() => previewAccent(isRecolored ? draft : null), [draft, isRecolored])
  useEffect(() => () => previewAccent(null), [])

  const reset = () => {
    // 没有保存的直接退回去，存过的要问一句。
    if (!isEdited) return setDraft(preset!)
    ask({
      title: `恢复「${saved.name}」的默认设置？`,
      description: '名称和颜色回到自带的样子。',
      action: '恢复',
      onSubmit: () => Promise.resolve(drop(saved)),
    })
  }
  const remove = () =>
    ask({
      title: `删除「${saved.name}」？`,
      description: '删除后无法恢复。',
      action: '删除',
      danger: true,
      onSubmit: () => Promise.resolve(drop(saved)),
    })

  return (
    <div className="space-y-3 px-4.5 pb-4">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm">
          名称
        </label>
        <div className="grid justify-items-end gap-1">
          <Input
            id={id}
            value={draft.name}
            maxLength={MAX_NAME}
            aria-invalid={fault !== null}
            onChange={({ target }) => setDraft({ ...draft, name: target.value })}
            className="w-40"
          />
          {fault && (
            <p role="alert" className="text-xs text-destructive">
              {fault}
            </p>
          )}
        </div>
      </div>
      <Colors colors={draft} onChange={(colors) => setDraft({ ...draft, ...colors })} />
      {isDark && isFaint(draft.primary) && (
        <p role="status" className="text-xs text-warning">
          主色和卡片差不多深，不容易看清，建议调亮一点。
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={!isDirty || fault !== null}
          onClick={() => save({ ...draft, name: draft.name.trim() })}
        >
          保存
        </Button>
        <Button size="sm" onClick={() => onSaveAs(draft)}>
          另存为新主题
        </Button>
        <div className="ml-auto">
          {preset && (isEdited || isDirty) && (
            <Button size="sm" variant="ghost" onClick={reset}>
              恢复默认
            </Button>
          )}
          {!preset && (
            <Button size="sm" variant="ghost" className="text-destructive" onClick={remove}>
              删除
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

interface CreatorProps {
  initial: AccentTheme
  themes: AccentTheme[]
  onClose: () => void
}

function Creator({ initial, themes, onClose }: CreatorProps) {
  const id = useId()
  const [draft, setDraft] = useState(initial)
  const fault = faultOf(draft.name, themes)
  return (
    <Dialog onClose={onClose} title="新主题" className="max-w-xl">
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (fault) return
          save({ ...draft, name: draft.name.trim() })
          onClose()
        }}
      >
        <div className="grid gap-1.5">
          <label htmlFor={id} className="text-sm">
            名称
          </label>
          <Input
            id={id}
            autoFocus
            value={draft.name}
            maxLength={MAX_NAME}
            aria-invalid={fault !== null}
            onFocus={(event) => event.target.select()}
            onChange={({ target }) => setDraft({ ...draft, name: target.value })}
          />
          {fault && (
            <p role="alert" className="text-xs text-destructive">
              {fault}
            </p>
          )}
        </div>
        <Colors colors={draft} onChange={(colors) => setDraft({ ...draft, ...colors })} />
        <DialogActions>
          <Button onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={fault !== null}>
            创建
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
