import { Cancel01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { aiModel, isForWriting, MAX_MODELS } from '@juben/contract'
import { useState } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import { Button } from '@/components/ui/button.tsx'
import { Choices } from '@/components/ui/choices.tsx'
import { Help } from '@/components/ui/hint.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Input } from '@/components/ui/input.tsx'
import { messageOf, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import type { ProviderForm, TypedModel } from './provider-dialog.tsx'

interface ModelsProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 这里只看填的，不看交上去的。
  form: UseFormReturn<ProviderForm, unknown, any>
  /** 选好的。 */
  models: TypedModel[]
  /** 有的接口列不出模型，先给这几个来选。 */
  suggested: readonly string[]
  isAdding: boolean
  /** 问接口有哪些模型。接口没有填对就是 null。 */
  list: () => Promise<string[] | null>
}

/** 选这一家的哪几个模型来写，和给它们填别名、单价。 */
export function Models({ form, models, suggested, isAdding, list }: ModelsProps) {
  const listing = useAction({ isQuiet: true })
  const [listed, setListed] = useState<string[] | null>(null)
  const [view, setView] = useState<'picked' | 'all'>(isAdding ? 'all' : 'picked')
  const [typed, setTyped] = useState('')
  /** 连画图、配音这些不是写文字的也列出来。 */
  const [isEvery, setIsEvery] = useState(false)
  const picked = models.map(({ id }) => id)
  const all = [...new Set([...picked, ...(listed ?? suggested)])]
  const writing = all.filter((id) => isEvery || picked.includes(id) || isForWriting(id))
  const hidden = all.length - writing.length
  const shown = (view === 'picked' ? picked : writing).filter((id) =>
    id.toLowerCase().includes(typed.trim().toLowerCase()),
  )

  const set = (next: TypedModel[]) => form.setValue('models', next, { shouldDirty: true, shouldValidate: true })
  const drop = (id: string) => set(models.filter((model) => model.id !== id))
  const add = (id: string) => set([...models, { id, name: '', input: '', output: '' }])
  const toggle = (id: string) => (picked.includes(id) ? drop(id) : add(id))
  const update = (at: number, changes: Partial<TypedModel>) => set(models.with(at, { ...models[at]!, ...changes }))
  const load = () =>
    listing.run(async () => {
      const found = await list()
      if (!found) return
      setListed(found)
      setView('all')
    })

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Choices
          label="看哪些模型"
          value={view}
          options={{ picked: `已选 ${picked.length}`, all: '全部' }}
          onChange={(next) => {
            setView(next)
            if (next === 'all' && !listed && !listing.isPending) load()
          }}
        />
        <Input
          type="search"
          aria-label="筛选模型"
          placeholder="筛选模型"
          autoComplete="off"
          className="min-w-32 flex-1"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
        />
        <Button variant="ghost" disabled={listing.isPending} onClick={load}>
          {listing.isPending ? '正在读…' : listed ? '重新获取' : '获取模型'}
        </Button>
      </div>
      {listing.error && !listing.isPending && (
        <p role="alert" className="text-[13px] text-destructive wrap-anywhere">
          没有读到模型：{messageOf(listing.error)}
          {all.length === 0 && ' 可以在下面手动添加。'}
        </p>
      )}
      {shown.length > 0 && (
        <ul aria-label="模型" className="flex max-h-52 flex-wrap gap-2 overflow-y-auto">
          {shown.map((id) => (
            <li key={id} className="max-w-full">
              <Pill id={id} isOn={picked.includes(id)} onClick={() => toggle(id)} />
            </li>
          ))}
        </ul>
      )}
      {shown.length === 0 && !listing.isPending && !listing.error && (
        <p className="text-[13px] text-muted-foreground">
          {typed.trim()
            ? `没有找到「${typed.trim()}」。`
            : view === 'picked'
              ? '还没有选模型。'
              : '填好密钥，点「获取模型」，再选要用的。'}
        </p>
      )}
      {view === 'all' && hidden > 0 && (
        <button type="button" className="text-[13px] text-muted-foreground underline" onClick={() => setIsEvery(true)}>
          还有 {hidden} 个不像写文字的，也列出来
        </button>
      )}
      <Manual taken={picked} onAdd={add} />
      {models.length > 0 && (
        <details open={models.length <= 3} className="text-[13px]">
          <summary className="w-fit cursor-pointer text-muted-foreground">模型详情</summary>
          <ul className="mt-3 grid gap-4">
            {models.map((model, at) => (
              <Detail
                key={model.id}
                model={model}
                errors={form.formState.errors.models?.[at]}
                onChange={(changes) => update(at, changes)}
                onDrop={() => drop(model.id)}
              />
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

const Pill = ({ id, isOn, onClick }: { id: string; isOn: boolean; onClick: () => void }) => (
  <button
    type="button"
    aria-pressed={isOn}
    aria-label={id}
    onClick={onClick}
    className={cn(
      'inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-xs',
      isOn ? 'border-primary/45 bg-primary/10' : 'border-input text-muted-foreground hover:text-foreground',
    )}
  >
    {isOn && <Icon icon={Tick02Icon} size={14} />}
    <span className="truncate">{id}</span>
    {isOn && <Icon icon={Cancel01Icon} size={14} />}
  </button>
)

/** 接口列不出来的，自己填编号。 */
function Manual({ taken, onAdd }: { taken: string[]; onAdd: (id: string) => void }) {
  const [typed, setTyped] = useState('')
  const id = aiModel.safeParse(typed)
  const canAdd = id.success && !taken.includes(id.data) && taken.length < MAX_MODELS
  const add = () => {
    if (!canAdd) return
    onAdd(id.data)
    setTyped('')
  }
  return (
    <details className="text-[13px]">
      <summary className="w-fit cursor-pointer text-muted-foreground">手动添加模型</summary>
      <div className="mt-2 flex gap-2">
        <Input
          aria-label="模型编号"
          placeholder="照供应商网站上写的填，例如 deepseek-v4-pro"
          autoComplete="off"
          spellCheck={false}
          className="font-mono text-[13px]"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            add()
          }}
        />
        <Button aria-disabled={!canAdd} onClick={add}>
          添加
        </Button>
      </div>
    </details>
  )
}

const PRICE_HELP = '按供应商网站上写的价格填，「用量」里才算得出花了多少钱。不填也能写。'

interface DetailProps {
  model: TypedModel
  errors: Partial<Record<keyof TypedModel, { message?: string }>> | undefined
  onChange: (changes: Partial<TypedModel>) => void
  onDrop: () => void
}

const Detail = ({ model: { id, name, input, output }, errors, onChange, onDrop }: DetailProps) => (
  <li className="grid gap-2">
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={id}>
        {id}
      </span>
      <button
        type="button"
        aria-label={`去掉 ${id}`}
        onClick={onDrop}
        className="rounded-md p-1 text-muted-foreground hover:text-foreground"
      >
        <Icon icon={Cancel01Icon} />
      </button>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Input
        aria-label={`${id} 的别名`}
        aria-invalid={Boolean(errors?.name)}
        placeholder="别名，不填就显示编号"
        className="min-w-40 flex-1"
        value={name}
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <Input
        aria-label={`${id} 的输入单价`}
        aria-invalid={Boolean(errors?.input)}
        inputMode="decimal"
        placeholder="输入"
        className="w-20"
        value={input}
        onChange={(event) => onChange({ input: event.target.value })}
      />
      <Input
        aria-label={`${id} 的输出单价`}
        aria-invalid={Boolean(errors?.output)}
        inputMode="decimal"
        placeholder="输出"
        className="w-20"
        value={output}
        onChange={(event) => onChange({ output: event.target.value })}
      />
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        元 / 百万 token
        <Help text={PRICE_HELP} />
      </span>
    </div>
    {[errors?.name, errors?.input, errors?.output].map(
      (error, at) =>
        error && (
          <p key={at} role="alert" className="text-destructive">
            {error.message}
          </p>
        ),
    )}
  </li>
)
