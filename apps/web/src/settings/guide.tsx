import { api } from '@juben/contract'
import type { AiSettings } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Link } from 'wouter'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { ask } from '@/components/ask.tsx'
import { ListState } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Textarea } from '@/components/ui/input.tsx'
import { Picker } from '@/components/ui/picker.tsx'
import { useAi } from '@/lib/ai.ts'
import { call, queryClient, useAction } from '@/lib/api.ts'
import { GUIDE_HREF, PROVIDERS_HREF } from '@/lib/hrefs.ts'
import { SettingsLayout } from './layout.tsx'
import { Row, Section } from './section.tsx'

const settingsKey = ['ai', 'settings']

/** 管理员在这里选写分镜先用哪个模型，改写作要求。 */
export function GuidePage() {
  const settings = useQuery({ queryKey: settingsKey, queryFn: () => call(api.aiSettings) })
  return (
    <SettingsLayout href={GUIDE_HREF}>
      <div className="max-w-[880px] space-y-6">
        <Model />
        <ListState query={settings} isEmpty={false} empty={null}>
          {settings.data && <Guide settings={settings.data} />}
        </ListState>
      </div>
    </SettingsLayout>
  )
}

function Model() {
  const ai = useAi()
  const { run, isPending } = useAction()
  if (!ai.data) return null
  const { model, models } = ai.data
  return (
    <Section id="model" title="模型">
      <Row
        label="先选好的模型"
        notes={
          <p>
            {model === null
              ? '还没有能用的模型。加一家供应商以后，编辑打开剧本就能看到「AI 写分镜」。'
              : '写的时候还能换别的。'}
            写的时候只把写作要求、剧本名、小故事和临时加的要求发给供应商，别的剧本、评论和成员名字都不发。
          </p>
        }
      >
        {model === null ? (
          <Button asChild size="sm" variant="primary">
            <Link href={PROVIDERS_HREF}>去加供应商</Link>
          </Button>
        ) : (
          <Picker
            aria-label="先选好的模型"
            className="w-56"
            disabled={isPending}
            value={model}
            options={models.map(({ key, name }) => ({ key, label: name }))}
            onChange={(next) => run(() => call(api.updateAiSettings, { body: { model: next } }))}
          />
        )}
      </Row>
    </Section>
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
    <section aria-labelledby="guide" className="space-y-2">
      <h2 id="guide" className="px-1 text-xs text-muted-foreground">
        写作要求
      </h2>
      <p className="px-1 text-xs leading-relaxed text-muted-foreground">
        每次写之前先给 AI
        看这一段。常用的角色长什么样、什么脾气、有什么不能做，都写在这里，每次写出来才一样。写几格、每格多少秒和交回的格式由
        Plume 自己加上，不用写。
      </p>
      <Textarea
        aria-label="写作要求"
        rows={22}
        className="block rounded-xl bg-card px-4.5 py-3.5 leading-relaxed"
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
