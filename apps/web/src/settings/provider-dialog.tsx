import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons'
import { zodResolver } from '@hookform/resolvers/zod'
import { aiKey, aiModel, api, gatewayUrl, presetOf, PRESETS, providerInput, providerModel } from '@juben/contract'
import type { Preset, Provider } from '@juben/contract'
import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { ask } from '@/components/ask.tsx'
import { BrandIcon } from '@/components/brand-icon.tsx'
import { SaveProblem } from '@/components/save-problem.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Input } from '@/components/ui/input.tsx'
import { SecretInput } from '@/components/ui/secret-input.tsx'
import { Switch } from '@/components/ui/switch.tsx'
import { call, callSlowly, messageOf, useAction } from '@/lib/api.ts'
import { formatMoment } from '@/lib/format.ts'
import { Models } from './provider-models.tsx'

/** 单价在框里是字，空的就是没有填。 */
const typedPrice = z
  .string()
  .trim()
  .transform((text) => (text === '' ? null : Number(text)))
  .pipe(providerModel.shape.input)

/** provider 是正在改的那一家，密钥可以不填，用存着的。换了地址，存着的就不能用。 */
const formOf = (provider: Provider | undefined) =>
  providerInput
    .extend({
      key: z.union([z.literal(''), aiKey]),
      models: z
        .array(z.object({ id: aiModel, name: providerModel.shape.name, input: typedPrice, output: typedPrice }))
        .pipe(providerInput.shape.models),
    })
    .superRefine(({ url, key }, ctx) => {
      if (key || (provider?.hasKey && provider.url === url)) return
      const message = provider?.hasKey ? '换了接口地址，要重新填密钥' : '请填密钥'
      ctx.addIssue({ code: 'custom', path: ['key'], message })
    })
export type ProviderForm = z.input<ReturnType<typeof formOf>>
export type TypedModel = ProviderForm['models'][number]

const textOf = (price: number | null) => (price === null ? '' : String(price))
const typedOf = (models: Provider['models']): TypedModel[] =>
  models.map(({ input, output, ...model }) => ({ ...model, input: textOf(input), output: textOf(output) }))

type ProviderDialogProps = { onClose: () => void } & (
  | { provider: Provider; preset?: undefined; onAdded?: undefined }
  | { provider?: undefined; preset: Preset; onAdded: () => void }
)

/** 加一家，或者改一家。保存前先试着问一句，通了才存。 */
export function ProviderDialog({ provider, preset, onClose, onAdded }: ProviderDialogProps) {
  const known = preset ?? presetOf(provider.url)
  const form = useForm<ProviderForm, unknown, z.output<ReturnType<typeof formOf>>>({
    resolver: zodResolver(formOf(provider)),
    defaultValues: provider
      ? { name: provider.name, url: provider.url, key: '', models: typedOf(provider.models) }
      : { name: preset.name, url: preset.url, key: '', models: [] },
  })
  const { errors, dirtyFields, isDirty } = form.formState
  const url = useWatch({ control: form.control, name: 'url' })
  const models = useWatch({ control: form.control, name: 'models' })
  const saving = useAction({ isQuiet: true })
  const isBusy = saving.isPending

  /** 只抄了 IP 和端口的，后面那一截帮着补上。 */
  const completeUrl = () => {
    const typed = form.getValues('url')
    const full = known?.kind === 'team' ? gatewayUrl(typed) : typed
    if (full !== typed) form.setValue('url', full, { shouldDirty: true })
  }
  const save = form.handleSubmit(({ name, url, key, models }) =>
    saving.run(async () => {
      if (!provider) await callSlowly(api.addProvider, { body: { name, url, key, models } })
      else {
        const body = {
          ...(dirtyFields.name && { name }),
          ...(key && { url, key }),
          ...(dirtyFields.models && { models }),
        }
        if (Object.keys(body).length > 0) await callSlowly(api.updateProvider, { params: { id: provider.id }, body })
      }
      toast.success(provider ? '改好了' : `加好了「${name}」`)
      onClose()
      onAdded?.()
    }),
  )
  const remove = () =>
    ask({
      title: `删除「${provider!.name}」？`,
      description: '密钥会一起删掉。以前的用量还在。',
      action: '删除',
      danger: true,
      onSubmit: async () => {
        await call(api.removeProvider, { params: { id: provider!.id } })
        onClose()
      },
    })
  /** 现在填的接口。没有填对就在框下面说，返回 null。 */
  const endpoint = async () => {
    completeUrl()
    if (!(await form.trigger(['url', 'key']))) return null
    const { url, key } = form.getValues()
    return { ...(provider && { id: provider.id }), url, ...(key.trim() && { key }) }
  }

  // 常用的几家地址是现成的，收起来；自己填的、公司网关的，要看得到。
  const isAddressPlain = known === null || known.kind === 'team' || !PRESETS.includes(known)
  const address = (
    <Input
      id="provider-url"
      aria-label="接口地址"
      aria-invalid={Boolean(errors.url)}
      placeholder={known?.kind === 'team' ? 'http://192.168.0.8:5180' : 'https://api.example.com/v1'}
      spellCheck={false}
      className="font-mono text-[13px]"
      {...form.register('url', { onBlur: completeUrl })}
    />
  )
  return (
    <Dialog
      onClose={() => !isBusy && onClose()}
      isFilled={isDirty || isBusy}
      className="max-w-[680px] grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-xl"
      title={
        <span className="flex items-center gap-3">
          <BrandIcon url={url || preset?.url || ''} name={provider?.name ?? (preset!.name || '+')} className="size-8" />
          <span className="min-w-0 truncate">
            {provider ? `编辑 ${provider.name}` : `添加${preset.name ? ` ${preset.name}` : '供应商'}`}
          </span>
          {provider && <OnOff provider={provider} />}
        </span>
      }
    >
      <form
        className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-4"
        data-half-done={isDirty || isBusy || undefined}
        onSubmit={(event) => {
          completeUrl()
          void save(event)
        }}
      >
        <fieldset disabled={isBusy} className="-m-1 min-w-0 space-y-4 overflow-y-auto border-t p-1 pt-5">
          {provider?.fault && <Fault id={provider.id} fault={provider.fault} />}
          <Line label="名称" htmlFor="provider-name" error={errors.name?.message}>
            <Input id="provider-name" aria-invalid={Boolean(errors.name)} {...form.register('name')} />
          </Line>
          {isAddressPlain && (
            <Line label="接口地址" htmlFor="provider-url" error={errors.url?.message}>
              {address}
              {known?.kind === 'team' && (
                <p className="mt-1.5 text-xs text-muted-foreground">
                  打开那台电脑上的 Atelier，把「设置 → 网关」里的地址和密钥抄过来。
                </p>
              )}
            </Line>
          )}
          <Line label="API 密钥" htmlFor="provider-key" error={errors.key?.message}>
            <div className="flex items-center gap-3">
              <SecretInput
                id="provider-key"
                aria-invalid={Boolean(errors.key)}
                placeholder={
                  provider?.hasKey
                    ? '已经填好，要换才重新填'
                    : known?.kind === 'team'
                      ? '管理 Atelier 的人给你的那一把'
                      : '从供应商网站复制过来'
                }
                className="flex-1"
                {...form.register('key')}
              />
              {known?.keyUrl && (
                <a
                  href={known.keyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex shrink-0 items-center gap-1 text-[13px] text-primary hover:underline"
                >
                  获取密钥
                  <Icon icon={ArrowUpRight01Icon} size={14} />
                </a>
              )}
            </div>
            {!isAddressPlain && (
              <details open={Boolean(errors.url)} className="mt-2 text-[13px] text-muted-foreground">
                <summary className="w-fit cursor-pointer">接口地址</summary>
                <div className="mt-2">{address}</div>
                {errors.url && <Problem>{errors.url.message}</Problem>}
              </details>
            )}
          </Line>
          <Line label="模型" error={errors.models?.message ?? errors.models?.root?.message}>
            <Models
              form={form}
              models={models}
              suggested={known?.models ?? []}
              isAdding={!provider}
              list={async () => {
                const typed = await endpoint()
                return typed && (await callSlowly(api.aiModels, { body: typed })).models
              }}
            />
          </Line>
          <Line label="连接">
            <Tester
              model={models[0]?.id}
              test={async (model) => {
                const typed = await endpoint()
                return typed && (await callSlowly(api.testProvider, { body: { ...typed, model } })).ms
              }}
            />
          </Line>
        </fieldset>
        <div className="grid gap-3 border-t pt-4">
          {saving.error && <SaveProblem error={saving.error} prefix="没有保存：" />}
          <div className="flex items-center justify-end gap-2">
            {provider && (
              <Button variant="ghost" disabled={isBusy} className="mr-auto text-destructive" onClick={remove}>
                删除
              </Button>
            )}
            <Button variant="ghost" disabled={isBusy} onClick={onClose}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={isBusy}>
              {isBusy ? '正在试…' : provider ? '保存修改' : '添加'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  )
}

interface LineProps {
  label: string
  htmlFor?: string
  error?: string | undefined
  children: ReactNode
}

/** 左边是名字，右边是要填的。窗口窄时名字在上面。 */
const Line = ({ label, htmlFor, error, children }: LineProps) => (
  <div className="grid gap-1.5 sm:grid-cols-[88px_minmax(0,1fr)] sm:gap-4">
    {htmlFor ? (
      <label htmlFor={htmlFor} className="text-[13px] text-muted-foreground sm:pt-2">
        {label}
      </label>
    ) : (
      <span className="text-[13px] text-muted-foreground sm:pt-2">{label}</span>
    )}
    <div className="min-w-0">
      {children}
      {error && <Problem>{error}</Problem>}
    </div>
  </div>
)

const Problem = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="mt-1.5 text-[13px] text-destructive wrap-anywhere">
    {children}
  </p>
)

/** 关掉的先不用，密钥和模型都留着。点了马上算，不用保存。 */
function OnOff({ provider: { id, name, isOn } }: { provider: Provider }) {
  const { run, isPending } = useAction()
  return (
    <Switch
      size="sm"
      aria-label={`启用 ${name}`}
      checked={isOn}
      disabled={isPending}
      onCheckedChange={(isOn) => run(() => call(api.updateProvider, { params: { id }, body: { isOn } }))}
    />
  )
}

function Fault({ id, fault }: { id: string; fault: NonNullable<Provider['fault']> }) {
  const { run, isPending } = useAction()
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-[13px]"
    >
      <p className="min-w-0 flex-1 basis-60 wrap-anywhere">
        {formatMoment(fault.at)} {fault.kind === 'balance' ? '欠费了' : '密钥用不了了'}，先用别家的。{fault.reason}
      </p>
      <Button size="sm" disabled={isPending} onClick={() => run(() => call(api.restoreProvider, { params: { id } }))}>
        {fault.kind === 'balance' ? '充过值了' : '重新用它'}
      </Button>
    </div>
  )
}

interface TesterProps {
  /** 拿哪个模型试。还没有选模型就不能试。 */
  model: string | undefined
  test: (model: string) => Promise<number | null>
}

/** 试着问一句，什么都不存。 */
function Tester({ model, test }: TesterProps) {
  const { run, isPending, error } = useAction({ isQuiet: true })
  const [ms, setMs] = useState<number | null>(null)
  const id = useId()
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        disabled={isPending || !model}
        aria-describedby={id}
        onClick={() => {
          setMs(null)
          run(async () => setMs(await test(model!)))
        }}
      >
        {isPending ? '正在试…' : '测试连接'}
      </Button>
      <p id={id} role="status" className="min-w-0 flex-1 text-[13px] text-muted-foreground wrap-anywhere">
        {!model && '先选一个模型。'}
        {ms !== null && <span className="text-success">通了，用了 {(ms / 1000).toFixed(1)} 秒。</span>}
        {error && !isPending && <span className="text-destructive">{messageOf(error)}</span>}
      </p>
    </div>
  )
}
