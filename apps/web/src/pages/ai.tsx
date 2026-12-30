import { zodResolver } from '@hookform/resolvers/zod'
import { aiKey, aiModel, aiUrl, api } from '@juben/contract'
import type { AiSettings } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { ask } from '@/components/ask.tsx'
import { SettingsShell } from '@/components/settings-shell.tsx'
import { ListState } from '@/components/shell.tsx'
import { TriedForm } from '@/components/tried-form.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Field, Input, Select, Textarea } from '@/components/ui/input.tsx'
import { call, callSlowly, queryClient, useAction } from '@/lib/api.ts'
import { FeishuSource } from './feishu-source.tsx'

const settingsKey = ['ai', 'settings']

/** 管理员在这里填文字 AI 接口，改写作要求，填热点机器人的飞书表格。 */
export function AiPage() {
  const settings = useQuery({ queryKey: settingsKey, queryFn: () => call(api.aiSettings) })
  return (
    <SettingsShell title="AI 写作">
      <ListState query={settings} isEmpty={false} empty={null}>
        {settings.data && (
          <>
            <Endpoint settings={settings.data} />
            <Guide settings={settings.data} />
            <FeishuSource hasAi={settings.data.hasKey} />
          </>
        )}
      </ListState>
    </SettingsShell>
  )
}

function Endpoint({ settings: { url, model, hasKey } }: { settings: AiSettings }) {
  const form = useForm({
    resolver: zodResolver(z.object({ url: aiUrl, key: hasKey ? z.literal('').or(aiKey) : aiKey, model: aiModel })),
    // 别人换了接口，框里跟着变，正在填的不动。
    values: { url, key: '', model },
    resetOptions: { keepDirtyValues: true },
  })
  const { errors, isDirty } = form.formState
  /** 接口列出来的模型。空的就自己填。 */
  const [models, setModels] = useState<string[]>([])
  /** 换了地址或密钥，就不再是那家的模型了。 */
  const anew = { onChange: () => setModels([]) }
  const saving = useAction()
  const listing = useAction()
  const isBusy = saving.isPending || listing.isPending

  const save = form.handleSubmit(({ url, key, model }) =>
    saving.run(async () => {
      const connection = { url, model, ...(key && { key }) }
      const saved = await callSlowly(api.updateAiSettings, { body: { connection } })
      form.reset({ url: saved.url, key: '', model: saved.model }, { keepDirtyValues: false })
      toast.success('接口通了，已经保存')
    }),
  )
  const list = async () => {
    if (!(await form.trigger(['url', 'key']))) return
    const { url, key, model } = form.getValues()
    listing.run(async () => {
      const found = await call(api.aiModels, { body: { url, ...(key && { key }) } })
      if (found.models.length === 0) return toast('这个接口没有列出模型，请自己填模型的名字')
      // 有的接口列不全，现在用的也留着。
      setModels([...new Set([model, ...found.models].filter(Boolean))])
    })
  }

  return (
    <section>
      <h2 className="mb-1 font-medium">文字 AI 接口</h2>
      <p className="mb-3 text-[13px] text-muted-foreground">
        {!hasKey && `${url ? '密钥要重新填。' : '还没有填。'}填好以后，编辑打开剧本就能看到「AI 写分镜」。`}
        写的时候只把写作要求、剧本名、小故事和临时加的要求发给这个接口，别的剧本、评论和成员名字都不发。
      </p>
      <TriedForm
        isDirty={isDirty}
        isBusy={isBusy}
        saving={saving}
        note="保存前先问它一句话，通了才存，最多等一分钟。"
        onSubmit={save}
      >
        <Field
          label="接口地址"
          hint="OpenAI 格式的接口都能用，填到 /v1 为止。用公司的 Atelier，就填「共享本机供应商」里的地址，后面加上 /gateway/v1/openai"
          error={errors.url?.message}
        >
          {(props) => (
            <Input
              {...props}
              {...form.register('url', anew)}
              placeholder="http://192.168.1.20:5180/gateway/v1/openai"
              spellCheck={false}
            />
          )}
        </Field>
        <Field label="密钥" hint="只存在主机上。存好以后谁都看不到，只能换新的。" error={errors.key?.message}>
          {(props) => (
            <Input
              {...props}
              {...form.register('key', anew)}
              type="password"
              autoComplete="new-password"
              placeholder={hasKey ? '已经填好，要换才填' : ''}
            />
          )}
        </Field>
        <Field label="模型" error={errors.model?.message}>
          {(props) => (
            <div className="flex gap-2">
              {models.length > 0 ? (
                <Select {...props} {...form.register('model')}>
                  <option value="">请选一个</option>
                  {models.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </Select>
              ) : (
                <Input {...props} {...form.register('model')} spellCheck={false} />
              )}
              {models.length > 0 ? (
                <Button onClick={() => setModels([])}>自己填</Button>
              ) : (
                <Button onClick={list}>{listing.isPending ? '正在列…' : '列出模型'}</Button>
              )}
            </div>
          )}
        </Field>
      </TriedForm>
    </section>
  )
}

interface Draft {
  text: string
  /** 从哪一份改起的。 */
  from: string
}

/** 改了还没保存的写作要求。去别的页面再回来、主机更新后页面自己刷新，都还在。 */
const useDraft = create(
  persist<{ draft: Draft | null }>(() => ({ draft: null }), {
    name: 'juben:guide-draft',
    storage: createJSONStorage(() => sessionStorage),
  }),
)

function Guide({ settings: { guide, isDefaultGuide } }: { settings: AiSettings }) {
  const { draft } = useDraft()
  const isChanged = draft !== null && draft.text !== guide
  const { run, isPending } = useAction()
  const edit = (text: string) => {
    const from = draft?.from ?? guide
    // 改回原样就当作没改过，别人存了新的会跟着变。
    useDraft.setState({ draft: text === from ? null : { text, from } })
  }
  const save = async (next: string | null) => {
    const saved = await call(api.updateAiSettings, { body: { guide: next } })
    queryClient.setQueryData(settingsKey, saved)
    // 等的时候接着打的字还留着，算从刚存好的这一份改起。
    useDraft.setState(({ draft }) => ({
      draft: next === null || !draft || draft.text === next ? null : { text: draft.text, from: saved.guide },
    }))
    toast.success(next === null ? '已经换回默认的写作要求' : '写作要求存好了，下一次写就用上')
  }
  return (
    <section className="mt-8">
      <h2 className="mb-1 font-medium">写作要求</h2>
      <p className="mb-3 text-[13px] text-muted-foreground">
        每次写之前先给 AI
        看这一段。常用的角色长什么样、什么脾气、有什么不能做，都写在这里，每次写出来才一样。写几格、每格多少秒和交回的格式由
        Plume 自己加上，不用写。
      </p>
      <Textarea
        aria-label="写作要求"
        rows={22}
        className="block leading-relaxed"
        data-kept
        value={draft?.text ?? guide}
        onChange={(event) => edit(event.target.value)}
      />
      {isChanged && draft.from !== guide && (
        <p role="alert" className="mt-2 text-[13px] text-destructive">
          你改的这段时间，别人保存过新的写作要求。现在保存会把它换掉。想看新的就点「不改了」，你改的要留就先复制到别处。
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={!isChanged || isPending} onClick={() => run(() => save(draft!.text))}>
          保存
        </Button>
        {isChanged && (
          <Button disabled={isPending} onClick={() => useDraft.setState({ draft: null })}>
            不改了
          </Button>
        )}
        {!isDefaultGuide && (
          <Button
            className="ml-auto"
            onClick={() =>
              ask({
                title: '恢复默认的写作要求？',
                description: '你们改过的内容会丢掉，找不回来。要留着的话，先复制到别处。',
                action: '恢复默认',
                danger: true,
                onSubmit: () => save(null),
              })
            }
          >
            恢复默认
          </Button>
        )}
      </div>
    </section>
  )
}
