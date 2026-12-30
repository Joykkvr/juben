import { zodResolver } from '@hookform/resolvers/zod'
import { Idea01Icon } from '@hugeicons/core-free-icons'
import { api, feishuAppId, feishuSecret, feishuTable, TOPIC_DAYS } from '@juben/contract'
import type { FeishuSettings } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Link } from 'wouter'
import { ListState } from '@/components/shell.tsx'
import { TriedForm } from '@/components/tried-form.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Field, Input } from '@/components/ui/input.tsx'
import { Switch } from '@/components/ui/switch.tsx'
import { useAi } from '@/lib/ai.ts'
import { call, useAction } from '@/lib/api.ts'
import { useFeishu } from '@/lib/feishu.ts'
import { PLUGINS_HREF, PROVIDERS_HREF } from '@/lib/hrefs.ts'
import { SettingsLayout } from './layout.tsx'

const NOTHING = `已经保存，但最近 ${TOPIC_DAYS} 天一条选题都没有读到`
/** 开了高级权限的表格，只给「可阅读」时不报错，只是一行都读不到。 */
export const WHY_NOTHING =
  '要是表格里明明有，多半是它开了高级权限：在表格的「添加文档应用」那里，把这个应用改成「可管理」'

/** 用不用都行的功能，排法和 Atelier 的一样：一行一个，右边是开关，打开了下面才是它的设置。 */
export function PluginsPage() {
  const feishu = useFeishu()
  const { run, isPending } = useAction()
  return (
    <SettingsLayout href={PLUGINS_HREF}>
      <ListState query={feishu} isEmpty={false} empty={null}>
        {feishu.data && (
          <ul aria-label="插件" className="divide-y rounded-xl border bg-card p-5">
            <li className="space-y-5">
              <div className="flex items-center gap-4">
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground"
                >
                  <Icon icon={Idea01Icon} />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="text-sm font-medium">飞书选题</h2>
                  <p className="text-xs text-muted-foreground">
                    在项目里列出热点机器人最近 {TOPIC_DAYS} 天选的题，勾上就让 AI 接着写
                  </p>
                </div>
                <Switch
                  aria-label="启用飞书选题"
                  checked={feishu.data.isOn}
                  disabled={isPending}
                  onCheckedChange={(isOn) => run(() => call(api.switchFeishu, { body: { isOn } }))}
                />
              </div>
              {feishu.data.isOn && <TopicSource />}
            </li>
          </ul>
        )}
      </ListState>
    </SettingsLayout>
  )
}

/** 从哪张飞书表格读选题。 */
function TopicSource() {
  const settings = useQuery({ queryKey: ['feishu', 'settings'], queryFn: () => call(api.feishuSettings) })
  return (
    <ListState query={settings} isEmpty={false} empty={null}>
      {settings.data && <Table settings={settings.data} />}
    </ListState>
  )
}

function Table({ settings: { appId, table, hasSecret } }: { settings: FeishuSettings }) {
  const ai = useAi()
  const form = useForm({
    resolver: zodResolver(
      z.object({
        appId: feishuAppId,
        secret: hasSecret ? z.literal('').or(feishuSecret) : feishuSecret,
        table: feishuTable,
      }),
    ),
    // 别人换了表格，框里跟着变，正在填的不动。
    values: { appId, secret: '', table },
    resetOptions: { keepDirtyValues: true },
  })
  const { errors, isDirty } = form.formState
  /** 刚存好的表格里，最近几天一条选题都没有。 */
  const [isEmpty, setIsEmpty] = useState(false)
  const anew = { onChange: () => setIsEmpty(false) }
  const saving = useAction()

  const save = form.handleSubmit(({ secret, ...rest }) =>
    saving.run(async () => {
      const saved = await call(api.updateFeishuSettings, { body: { ...rest, ...(secret && { secret }) } })
      form.reset({ appId: saved.appId, secret: '', table: saved.table }, { keepDirtyValues: false })
      setIsEmpty(saved.found === 0)
      // 可能已经去了别的页面，所以这句也弹出来。
      if (saved.found === 0) toast.warning(NOTHING)
      else toast.success(`读到了最近 ${TOPIC_DAYS} 天的 ${saved.found} 条选题，已经保存`)
    }),
  )

  return (
    <div className="max-w-[880px] space-y-4 sm:pl-13">
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        {!hasSecret && (table ? 'App Secret 要重新填。' : '还没有填。')}
        填好以后，编辑在项目里点「飞书选题」就能挑。Plume 只看这张表格，不往里写。
        {ai.data?.isReady === false && (
          <span className="text-warning">
            还要先加一家
            <Link href={PROVIDERS_HREF} className="mx-0.5 underline">
              供应商
            </Link>
            ，才能让 AI 写。
          </span>
        )}
      </p>
      <details open={!hasSecret} className="text-[13px] leading-relaxed">
        <summary className="cursor-pointer">下面这三样在哪里找（只用做一次）</summary>
        <Steps />
      </details>
      <TriedForm
        isDirty={isDirty}
        isBusy={saving.isPending}
        saving={saving}
        note="保存前先读一遍表格，读到了才存。"
        onSubmit={save}
      >
        <Field label="App ID" error={errors.appId?.message}>
          {(props) => (
            <Input {...props} {...form.register('appId', anew)} placeholder="cli_a1b2c3d4e5f6" spellCheck={false} />
          )}
        </Field>
        <Field label="App Secret" hint="只存在主机上。存好以后谁都看不到，只能换新的。" error={errors.secret?.message}>
          {(props) => (
            <Input
              {...props}
              {...form.register('secret', anew)}
              type="password"
              autoComplete="new-password"
              placeholder={hasSecret ? '已经填好，要换才填' : ''}
            />
          )}
        </Field>
        <Field
          label="表格链接"
          hint="打开热点机器人的表格，把浏览器地址栏里的网址整个复制过来"
          error={errors.table?.message}
        >
          {(props) => (
            <Input
              {...props}
              {...form.register('table', anew)}
              placeholder="https://公司.feishu.cn/base/…"
              spellCheck={false}
            />
          )}
        </Field>
        {isEmpty && (
          <p role="status" className="text-[13px] text-warning">
            {NOTHING}。{WHY_NOTHING}，再保存一次。
          </p>
        )}
      </TriedForm>
    </div>
  )
}

/** 按钮的名字照飞书后台上写的来。 */
const STEPS = [
  '左边点「权限管理」，再点「开通权限」。在应用身份那一页搜 bitable:app:readonly，勾上「查看、评论和导出多维表格」，确认开通。',
  '左边点「版本管理与发布」，再点「创建版本」。「可用范围」里要有这张表格的所有者。保存，然后申请发布。公司要审核的话，等管理员同意。',
  '打开热点机器人的表格，点右上角的「…」，再点「更多」里的「添加文档应用」，搜到刚才的应用，给它「可阅读」。搜不到，就是上一步还没有发布，或者可用范围里没有表格的所有者。',
  '回到飞书开发者后台，在「凭证与基础信息」里复制 App ID 和 App Secret，填到下面。',
]

const Steps = () => (
  <ol className="mt-2 grid list-decimal gap-1.5 pl-5 text-muted-foreground">
    <li>
      打开
      <a href="https://open.feishu.cn/app" target="_blank" rel="noreferrer" className="mx-0.5 underline">
        飞书开发者后台
      </a>
      ，点「创建企业自建应用」，名字可以叫 Plume。建议新建一个，不要用机器人那个，这样它除了看表格什么都做不了。
    </li>
    {STEPS.map((step) => (
      <li key={step}>{step}</li>
    ))}
  </ol>
)
