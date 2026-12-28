# Task 12: 剧本列表、导入和回收站

> 第 12 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 12 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 点进项目看到剧本列表，能导入 Markdown 并先预览；删掉的在回收站里能恢复，彻底删除要再确认。

**怎么验证：** `pnpm e2e`，新增 3 条。

**Files:**

- Create: `apps/web/src/pages/import-dialog.tsx` — 导入弹窗和预览
- Create: `apps/web/src/pages/scripts.tsx` — 项目页：剧本列表
- Create: `apps/web/src/pages/trash.tsx` — 回收站
- Modify: `apps/web/src/components/ui/input.tsx:9`
- Modify: `apps/web/src/components/ui/menu.tsx:46`
- Modify: `apps/web/src/lib/files.ts:15`
- Modify: `apps/web/src/app.tsx:12,40,41`
- Modify: `apps/web/src/components/shell.tsx:52,62`
- Test: `apps/web/e2e/library.spec.ts` — 剧本列表、导入、回收站

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/common.ts
const scriptTitle = label('剧本名', 120)
const STATUS_LABELS: Record<ScriptStatus, string>
type ScriptStatus = 'draft' | 'review' | 'approved'

// packages/contract/src/routes.ts
const api: Record<
  | 'projects'
  | 'scripts'
  | 'createScript'
  | 'updateScript'
  | 'trashScript'
  | 'restore'
  | 'copyScript'
  | 'trash'
  | 'purge',
  Route
>
const MAX_MARKDOWN_LENGTH = 2_000_000
type Script = {
  id: string
  projectId: string
  title: string
  status: 'draft' | 'review' | 'approved'
  defaultTarget: number
  segmentCount: number
  shotCount: number
  totalTenths: number
  updatedAt: string
  updatedBy: string
}
type TrashItem = { type: 'project' | 'script'; id: string; name: string; from: string | null; deletedAt: string }

// packages/script/src/markdown/import.ts
function importMarkdown(markdown: string): ImportedScript
interface ImportedScript {
  /** 没有一级标题时为 null，由调用方用文件名代替。 */
  title: string | null
  defaultTarget: number
  doc: JSONContent
}

// packages/script/src/nodes.ts
const scriptSchema: Schema

// packages/script/src/outline.ts
function buildOutline(doc: PMNode, defaultTarget: number): Outline
interface Outline {
  segments: OutlineSegment[]
  /** 格数，不含「未分格」。 */
  segmentCount: number
  shotCount: number
  totalTenths: number
}
interface OutlineSegment {
  /** 第一个格之前的镜归到「未分格」，它没有编号。 */
  id: string | null
  title: string
  pos: number
  targetTenths: number
  totalTenths: number
  /** 没填时长的镜数。 */
  missing: number
  status: SegmentStatus
  shots: OutlineShot[]
}
interface OutlineShot extends ShotContent {
  /** 镜号，每格从 1 开始，由位置算出来，不存进文档。 */
  no: number
  /** 在编辑器文档里的位置。 */
  pos: number
  segmentIndex: number
}
type SegmentStatus = 'empty' | 'ok' | 'mismatch' | 'missing'
interface ShotContent {
  id: string
  seconds: number | null
  size: ShotSize | null
  /** 每类文字按出现顺序排列，空段落不算。 */
  texts: Record<FieldKind, string[]>
  images: string[]
}

// packages/script/src/seconds.ts
function formatTotal(tenths: number): string

// apps/web/e2e/host.ts
const test: TestType<{ host: Host }>
class Host {
  url: string
  readonly problems: string[]
  constructor(browser: Browser, dir: string)
  start(): Promise<void>
  stop(signal: NodeJS.Signals = 'SIGKILL'): Promise<void>
  pause(): void
  resume(): void
  stranger(): Promise<Person>
  owner(): Promise<Person>
  member(name: string, role: Role = 'editor'): Promise<Person>
  script(markdown: string, title = '出游'): Promise<string>
}
interface Person {
  page: Page
  call: ReturnType<typeof createClient>
}

// apps/web/e2e/samples.ts
const fixture: (no: 1 | 2 | 3) => Promise<string>
const small: (...groups: string[]) => string

// apps/web/src/components/ask.tsx
const askText: (
  question: Omit<Question, 'answer' | 'danger'> & Required<Pick<Question, 'text'>>,
) => Promise<string | null>
const askConfirm: (question: Omit<Question, 'answer' | 'text'>) => Promise<boolean>
interface Question {
  title: string
  description?: ReactNode
  /** 有 text 时要填一行字，没有就只是确认。 */
  text?: { label: string; initial?: string; schema: z.ZodType<string, string> }
  action: string
  danger?: boolean
  answer: (value: string | null) => void
}

// apps/web/src/components/shell.tsx
function ListState({ query, isEmpty, empty, children }: ListStateProps): ReactNode
function Shell({ title, actions, children }: ShellProps): JSX.Element
interface ShellProps {
  title: ReactNode
  actions?: ReactNode
  children: ReactNode
}
interface ListStateProps {
  query: { isPending: boolean; isError: boolean; refetch: () => unknown }
  isEmpty: boolean
  empty: ReactNode
  children: ReactNode
}

// apps/web/src/components/ui/button.tsx
function Button({ className, variant, size, asChild, ...props }: ButtonProps): JSX.Element
type ButtonProps = ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }

// apps/web/src/components/ui/dialog.tsx
const Dialog: ({ open, onClose, title, description, className, children }: DialogProps) => JSX.Element
const DialogActions: ({ children }: { children: ReactNode }) => JSX.Element
interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  className?: string
  children?: ReactNode
}

// apps/web/src/components/ui/icon.tsx
const Icon: ({ icon, size = 16 }: { icon: IconSvgElement; size?: number }) => JSX.Element

// apps/web/src/components/ui/input.tsx
function Field({ label, error, children }: FieldProps): JSX.Element
const Input: ({ className, ...props }: ComponentProps<'input'>) => JSX.Element
interface FieldProps {
  label: string
  error?: string | undefined
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined }) => ReactNode
}

// apps/web/src/components/ui/menu.tsx
function Menu({ trigger, children }: MenuProps): JSX.Element
const MenuItem: ({
  className,
  danger,
  ...props
}: ComponentProps<typeof Primitive.Item> & { danger?: boolean }) => JSX.Element
interface MenuProps {
  /** 点它打开菜单。 */
  trigger: ReactNode
  children: ReactNode
}

// apps/web/src/lib/api.ts
const call: <P extends ZodType, B extends ZodType, R extends ZodType>(
  route: Route<P, B, R>,
  ...[input]: Args<Input<P, B>>
) => Promise<output<R>>
function useAction(): { run: (work: () => Promise<unknown>) => void; isPending: boolean }

// apps/web/src/lib/cn.ts
const cn: (...inputs: ClassValue[]) => string

// apps/web/src/lib/format.ts
const formatDateTime: (iso: string) => string

// apps/web/src/lib/me.ts
const useSignedIn: () => Me
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/web/src/components/ui/menu.tsx
const SubMenu: ({ label, children }: { label: string; children: ReactNode }) => JSX.Element
```

---

- [ ] **Step 1: 写测试**

新建 `apps/web/e2e/library.spec.ts`：

```ts
import { writeFile } from 'node:fs/promises'
import { expect, test } from './host.ts'
import { fixture, small } from './samples.ts'

test('项目和剧本：新建、改名、复制、移动、删除、恢复、彻底删除', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/')
  for (const name of ['出游', '回家']) {
    await page.getByRole('button', { name: '新建项目' }).click()
    await page.getByLabel('项目名').fill(name)
    await page.getByRole('button', { name: '新建', exact: true }).click()
    await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible()
  }
  await page.getByLabel('搜索项目').fill('回')
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await page.getByLabel('搜索项目').fill('')

  await page.getByRole('link', { name: /出游/ }).click()
  await expect(page).toHaveURL(/\/projects\//)
  const project = page.url()
  await page.getByRole('button', { name: '新建剧本' }).click()
  await page.getByLabel('剧本名').fill('第一集')
  await page.getByRole('button', { name: '新建', exact: true }).click()
  // 建好后直接离开列表去写，这里回到列表接着测。
  await expect(page).not.toHaveURL(project)
  await page.goto(project)

  const menu = async (script: string, item: string) => {
    await page.getByRole('button', { name: `${script} 的更多操作` }).click()
    await page.getByRole('menuitem', { name: item }).click()
  }
  await menu('第一集', '改名')
  await page.getByRole('textbox', { name: '剧本名' }).fill('第一集 出发')
  await page.getByRole('button', { name: '保存' }).click()
  await menu('第一集 出发', '复制')
  await expect(page.getByRole('link', { name: /第一集 出发 副本/ })).toBeVisible()
  await menu('第一集 出发 副本', '移到别的项目')
  await page.getByRole('menuitem', { name: '回家' }).click()
  await expect(page.getByRole('link', { name: /副本/ })).toBeHidden()

  await menu('第一集 出发', '删除')
  await expect(page.getByText('还没有剧本')).toBeVisible()
  await page.getByRole('button', { name: '撤销' }).click()
  await expect(page.getByRole('link', { name: /第一集 出发/ })).toBeVisible()

  await menu('第一集 出发', '删除')
  await page.getByRole('link', { name: '回收站' }).click()
  await page.getByRole('button', { name: '彻底删除' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '彻底删除' }).click()
  await expect(page.getByText('回收站是空的')).toBeVisible()
})

test('导入：先预览，确认后得到一份新剧本', async ({ host }) => {
  const { page } = await host.owner()
  await host.script(small('甲'))
  await page.goto('/')
  await page.getByRole('link', { name: /线上出游远行/ }).click()
  await expect(page).toHaveURL(/\/projects\//)
  const project = page.url()
  await page.getByRole('button', { name: '导入' }).click()
  await page.getByLabel('剧本文字').fill(await fixture(2))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('6 格 · 33 镜 · 共 90.0 秒')).toBeVisible()
  await expect(dialog.getByText('15.0 / 15.0 秒')).toHaveCount(6)
  await expect(page.getByLabel('剧本名')).toHaveValue('样本2 · 六格剧本')
  await dialog.getByRole('button', { name: '导入' }).click()
  await expect(page).not.toHaveURL(project)
  await page.goto(project)
  await expect(page.getByRole('link', { name: /样本2/ })).toContainText('6 格 · 33 镜 · 90.0 秒')
})

test('导入文件：旧记事本的 GBK 文件也能认，没有镜头时说明白', async ({ host }, info) => {
  const { page } = await host.owner()
  await host.script(small('甲'))
  // 「出门」两个字的 GBK 编码。
  const file = info.outputPath('第二集.txt')
  await writeFile(file, Buffer.from([0xb3, 0xf6, 0xc3, 0xc5]))
  await page.goto('/')
  await page.getByRole('link', { name: /线上出游远行/ }).click()
  await page.getByRole('button', { name: '导入' }).click()
  await page.getByLabel('选文件').setInputFiles(file)
  await expect(page.getByLabel('剧本文字')).toHaveValue('出门')
  await expect(page.getByText('没有识别到镜头')).toBeVisible()
  await expect(page.getByLabel('剧本名')).toHaveValue('第二集')
})
```

- [ ] **Step 2: 运行，确认失败**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test library.spec -x
```

预期：失败，`1 failed`。要等几秒到半分钟。加了 `-x`，第一条不通过就停。

- [ ] **Step 3: 补上要用的组件和工具**

Windows 记事本存的旧文件可能是 GBK 编码，按 UTF-8 读不通时改用它。

修改 `apps/web/src/components/ui/input.tsx`：

```diff
--- a/apps/web/src/components/ui/input.tsx
+++ b/apps/web/src/components/ui/input.tsx
@@ -7,6 +7,10 @@
 
 export const Input = ({ className, ...props }: ComponentProps<'input'>) => (
   <input className={cn(control, 'h-9 px-3', className)} {...props} />
+)
+
+export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => (
+  <textarea className={cn(control, 'px-3 py-2', className)} {...props} />
 )
 
 export const Select = ({ className, ...props }: ComponentProps<'select'>) => (
```

修改 `apps/web/src/components/ui/menu.tsx`：

```diff
--- a/apps/web/src/components/ui/menu.tsx
+++ b/apps/web/src/components/ui/menu.tsx
@@ -44,3 +44,17 @@
 export const MenuLabel = ({ children }: { children: ReactNode }) => (
   <Primitive.Label className="px-2.5 py-1.5 text-xs text-muted-foreground">{children}</Primitive.Label>
 )
+
+export const SubMenu = ({ label, children }: { label: string; children: ReactNode }) => (
+  <Primitive.Sub>
+    <Primitive.SubTrigger className={cn(row, 'justify-between')}>
+      {label}
+      <span aria-hidden>›</span>
+    </Primitive.SubTrigger>
+    <Primitive.Portal>
+      <Primitive.SubContent sideOffset={4} collisionPadding={8} className={surface}>
+        {children}
+      </Primitive.SubContent>
+    </Primitive.Portal>
+  </Primitive.Sub>
+)
```

修改 `apps/web/src/lib/files.ts`：

```diff
--- a/apps/web/src/lib/files.ts
+++ b/apps/web/src/lib/files.ts
@@ -13,3 +13,13 @@
   area.remove()
   return copied
 }
+
+/** 读文字文件。Windows 记事本存的旧文件可能是 GBK 编码，按 UTF-8 读不通时改用它。 */
+export async function readText(file: File): Promise<string> {
+  const bytes = await file.arrayBuffer()
+  try {
+    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
+  } catch {
+    return new TextDecoder('gb18030').decode(bytes)
+  }
+}
```

- [ ] **Step 4: 写导入弹窗**

预览用的识别函数和主机写入时用的是同一个，所以看到的就是会得到的。

新建 `apps/web/src/pages/import-dialog.tsx`：

```tsx
import { zodResolver } from '@hookform/resolvers/zod'
import { api, MAX_MARKDOWN_LENGTH, scriptTitle } from '@juben/contract'
import { buildOutline, formatTotal, importMarkdown, scriptSchema } from '@juben/script'
import type { Outline } from '@juben/script'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { Field, Input, Textarea } from '@/components/ui/input.tsx'
import { call, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { readText } from '@/lib/files.ts'

interface ImportDialogProps {
  projectId: string
  onClose: () => void
  onDone: (scriptId: string) => void
}

const formSchema = z.object({ title: scriptTitle })

/** 粘贴文字或选文件，先预览认出了什么，确认后才新建剧本。 */
export function ImportDialog({ projectId, onClose, onDone }: ImportDialogProps) {
  const [markdown, setMarkdown] = useState('')
  const preview = useMemo(() => {
    if (!markdown.trim()) return null
    const { title, defaultTarget, doc } = importMarkdown(markdown)
    return { title, outline: buildOutline(scriptSchema.nodeFromJSON(doc), defaultTarget) }
  }, [markdown])
  const form = useForm({ resolver: zodResolver(formSchema), defaultValues: { title: '' } })
  const { run, isPending } = useAction()

  // 名字优先用文中的一级标题，其次是文件名。自己改过名字以后就不再动它。
  const load = (text: string, fileName?: string) => {
    setMarkdown(text)
    if (form.formState.dirtyFields.title) return
    form.reset({ title: importMarkdown(text).title || fileName || '未命名剧本' })
  }
  const submit = form.handleSubmit(({ title }) =>
    run(async () => onDone((await call(api.createScript, { body: { projectId, title, markdown } })).id)),
  )

  return (
    <Dialog
      open
      onClose={onClose}
      title="导入剧本"
      description="粘贴文字，或选 .md、.txt 文件。导入后是一份新剧本，不会覆盖已有内容。"
      className="max-w-2xl"
    >
      <form className="grid gap-4" onSubmit={submit}>
        <input
          type="file"
          accept=".md,.txt"
          aria-label="选文件"
          className="text-[13px] text-muted-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-transparent file:px-3 file:py-1.5 file:text-foreground"
          onChange={async (event) => {
            const file = event.target.files?.[0]
            if (file) load(await readText(file), file.name.replace(/\.[^.]+$/, ''))
          }}
        />
        <Textarea
          aria-label="剧本文字"
          rows={preview ? 6 : 12}
          maxLength={MAX_MARKDOWN_LENGTH}
          placeholder={'**1（2.5s）**\n画面文字……\n镜头：……\n音效：……'}
          value={markdown}
          onChange={(event) => load(event.target.value)}
        />
        {preview && (
          <>
            <Field label="剧本名" error={form.formState.errors.title?.message}>
              {(props) => <Input {...props} {...form.register('title')} />}
            </Field>
            <Preview outline={preview.outline} />
          </>
        )}
        <DialogActions>
          <Button onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={!preview || isPending}>
            导入
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

function Preview({ outline }: { outline: Outline }) {
  if (outline.shotCount === 0) {
    return <p className="text-[13px] text-warning">没有识别到镜头，会作为普通文字导入。</p>
  }
  const unsized = outline.segments.flatMap(({ title, shots }) => {
    const numbers = shots.filter(({ size }) => size === null).map(({ no }) => no)
    return numbers.length > 0 ? [{ title, numbers }] : []
  })
  return (
    <div className="grid gap-2 text-[13px]">
      <p className="font-medium">
        {outline.segmentCount} 格 · {outline.shotCount} 镜 · 共 {formatTotal(outline.totalTenths)} 秒
      </p>
      <ul className="grid max-h-48 gap-1 overflow-auto tabular-nums">
        {outline.segments.map(({ id, title, shots, totalTenths, targetTenths, missing, status }) => (
          <li key={id ?? 'ungrouped'} className="flex gap-3">
            <span className="min-w-0 flex-1 truncate">{title}</span>
            <span className="text-muted-foreground">{shots.length} 镜</span>
            <span className={cn((status === 'mismatch' || status === 'missing') && 'text-destructive')}>
              {missing > 0 && `${missing} 镜没填时长，`}
              {formatTotal(totalTenths)} / {formatTotal(targetTenths)} 秒
            </span>
          </li>
        ))}
      </ul>
      {unsized.length > 0 && (
        <details className="text-muted-foreground">
          <summary className="cursor-pointer">
            {unsized.reduce((sum, { numbers }) => sum + numbers.length, 0)} 镜没识别到景别，先留空，导入后可以自己选
          </summary>
          <ul className="mt-1 grid gap-0.5 pl-4">
            {unsized.map(({ title, numbers }) => (
              <li key={title}>
                {title}：第 {numbers.join('、')} 镜
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
```

- [ ] **Step 5: 写剧本列表和回收站**

新建 `apps/web/src/pages/scripts.tsx`：

```tsx
import { Add01Icon, ArrowLeft01Icon, FileImportIcon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, scriptTitle, STATUS_LABELS } from '@juben/contract'
import type { Script } from '@juben/contract'
import { formatTotal } from '@juben/script'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Link, useLocation } from 'wouter'
import { askText } from '@/components/ask.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Input } from '@/components/ui/input.tsx'
import { Menu, MenuItem, SubMenu } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatDateTime } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'
import { ImportDialog } from './import-dialog.tsx'

export function ScriptsPage({ projectId }: { projectId: string }) {
  const canEdit = useSignedIn().user.role !== 'viewer'
  const [, navigate] = useLocation()
  const [search, setSearch] = useState('')
  const [isImporting, setImporting] = useState(false)
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => call(api.projects) })
  const scripts = useQuery({
    queryKey: ['scripts', projectId],
    queryFn: () => call(api.scripts, { params: { id: projectId } }),
  })
  const shown = (scripts.data ?? []).filter(({ title }) => title.includes(search.trim()))
  const { run } = useAction()

  const create = async () => {
    const title = await askText({ title: '新建剧本', text: { label: '剧本名', schema: scriptTitle }, action: '新建' })
    if (!title) return
    run(async () => {
      const script = await call(api.createScript, { body: { projectId, title } })
      navigate(`/scripts/${script.id}`)
    })
  }

  return (
    <Shell
      title={
        <>
          <Button asChild variant="ghost" size="icon">
            <Link href="/" aria-label="回到项目">
              <Icon icon={ArrowLeft01Icon} />
            </Link>
          </Button>
          <span className="truncate">{projects.data?.find(({ id }) => id === projectId)?.name}</span>
        </>
      }
      actions={
        <>
          <Input
            aria-label="搜索剧本"
            placeholder="搜索"
            className="w-44"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {canEdit && (
            <>
              <Button onClick={() => setImporting(true)}>
                <Icon icon={FileImportIcon} />
                导入
              </Button>
              <Button variant="primary" onClick={create}>
                <Icon icon={Add01Icon} />
                新建剧本
              </Button>
            </>
          )}
        </>
      }
    >
      <ListState
        query={scripts}
        isEmpty={shown.length === 0}
        empty={
          search ? '没有找到这个名字的剧本' : canEdit ? '还没有剧本，可以新建，也可以导入现有的 Markdown' : '还没有剧本'
        }
      >
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((script) => (
            <ScriptRow key={script.id} script={script} canEdit={canEdit} projects={projects.data ?? []} />
          ))}
        </ul>
      </ListState>
      {isImporting && (
        <ImportDialog
          projectId={projectId}
          onClose={() => setImporting(false)}
          onDone={(id) => navigate(`/scripts/${id}`)}
        />
      )}
    </Shell>
  )
}

interface ScriptRowProps {
  script: Script
  canEdit: boolean
  projects: { id: string; name: string }[]
}

function ScriptRow({ script, canEdit, projects }: ScriptRowProps) {
  const { run } = useAction()
  const ref = { params: { id: script.id } }
  const others = projects.filter(({ id }) => id !== script.projectId)

  const rename = async () => {
    const title = await askText({
      title: '改剧本名',
      text: { label: '剧本名', initial: script.title, schema: scriptTitle },
      action: '保存',
    })
    if (title) run(() => call(api.updateScript, { ...ref, body: { title } }))
  }
  const trash = () =>
    run(async () => {
      await call(api.trashScript, ref)
      toast('剧本已放进回收站', {
        action: {
          label: '撤销',
          onClick: () => run(() => call(api.restore, { body: { type: 'script', id: script.id } })),
        },
      })
    })

  return (
    <li className="flex items-center gap-2 pr-3 first:rounded-t-lg last:rounded-b-lg hover:bg-secondary/50">
      <Link href={`/scripts/${script.id}`} className="grid min-w-0 flex-1 gap-1 py-3 pl-4">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{script.title}</span>
          <span className="shrink-0 rounded-md bg-secondary px-1.5 text-xs leading-5 text-muted-foreground">
            {STATUS_LABELS[script.status]}
          </span>
        </span>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {script.segmentCount} 格 · {script.shotCount} 镜 · {formatTotal(script.totalTenths)} 秒
        </span>
      </Link>
      <span className="shrink-0 text-right text-[13px] text-muted-foreground">
        {script.updatedBy}
        <br />
        {formatDateTime(script.updatedAt)}
      </span>
      {canEdit && (
        <Menu
          trigger={
            <Button variant="ghost" size="icon" aria-label={`${script.title} 的更多操作`}>
              <Icon icon={MoreHorizontalIcon} />
            </Button>
          }
        >
          <MenuItem onSelect={rename}>改名</MenuItem>
          <MenuItem onSelect={() => run(() => call(api.copyScript, ref))}>复制</MenuItem>
          {others.length > 0 && (
            <SubMenu label="移到别的项目">
              {others.map(({ id, name }) => (
                <MenuItem
                  key={id}
                  onSelect={() => run(() => call(api.updateScript, { ...ref, body: { projectId: id } }))}
                >
                  {name}
                </MenuItem>
              ))}
            </SubMenu>
          )}
          <MenuItem danger onSelect={trash}>
            删除
          </MenuItem>
        </Menu>
      )}
    </li>
  )
}
```

新建 `apps/web/src/pages/trash.tsx`：

```tsx
import { api } from '@juben/contract'
import type { TrashItem } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { askConfirm } from '@/components/ask.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatDateTime } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'

export function TrashPage() {
  const isAdmin = useSignedIn().user.role === 'admin'
  const trash = useQuery({ queryKey: ['trash'], queryFn: () => call(api.trash) })
  const { run } = useAction()

  const purge = async ({ type, id, name }: TrashItem) => {
    const confirmed = await askConfirm({
      title: `彻底删除「${name}」？`,
      description: type === 'project' ? '项目和里面的所有剧本都会删掉，不能恢复。' : '这份剧本会删掉，不能恢复。',
      action: '彻底删除',
      danger: true,
    })
    if (confirmed) run(() => call(api.purge, { body: { type, id } }))
  }

  return (
    <Shell title="回收站">
      <ListState query={trash} isEmpty={trash.data?.length === 0} empty="回收站是空的">
        <ul className="divide-y rounded-lg border bg-card">
          {trash.data?.map((item) => (
            <li key={item.id} className="flex items-center gap-2 px-4 py-3">
              <div className="grid min-w-0 flex-1 gap-1">
                <span className="truncate font-medium">{item.name}</span>
                <span className="text-[13px] text-muted-foreground">
                  {item.from === null ? '项目' : `剧本，原来在「${item.from}」`} · {formatDateTime(item.deletedAt)} 删除
                </span>
              </div>
              <Button
                size="sm"
                onClick={() => run(() => call(api.restore, { body: { type: item.type, id: item.id } }))}
              >
                恢复
              </Button>
              {isAdmin && (
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => purge(item)}>
                  彻底删除
                </Button>
              )}
            </li>
          ))}
        </ul>
      </ListState>
    </Shell>
  )
}
```

- [ ] **Step 6: 接到网址和导航上**

修改 `apps/web/src/app.tsx`：

```diff
--- a/apps/web/src/app.tsx
+++ b/apps/web/src/app.tsx
@@ -10,6 +10,8 @@
 import { JoinPage, OwnerPage } from './pages/enter.tsx'
 import { MembersPage } from './pages/members.tsx'
 import { ProjectsPage } from './pages/projects.tsx'
+import { ScriptsPage } from './pages/scripts.tsx'
+import { TrashPage } from './pages/trash.tsx'
 
 export function App() {
   const theme = usePreferences((state) => state.theme)
@@ -38,7 +40,9 @@
       <MeContext value={me.data}>
         <Switch>
           <Route path="/" component={ProjectsPage} />
+          <Route path="/projects/:id">{({ id }) => <ScriptsPage key={id} projectId={id} />}</Route>
           {role === 'admin' && <Route path="/members" component={MembersPage} />}
+          {role !== 'viewer' && <Route path="/trash" component={TrashPage} />}
           <Route>
             <Redirect to="/" replace />
           </Route>
```

修改 `apps/web/src/components/shell.tsx`：

```diff
--- a/apps/web/src/components/shell.tsx
+++ b/apps/web/src/components/shell.tsx
@@ -50,7 +50,7 @@
   children: ReactNode
 }
 
-/** 首页、成员共用的外框。剧本页自己排版，不用它。 */
+/** 首页、成员、回收站共用的外框。剧本页自己排版，不用它。 */
 export function Shell({ title, actions, children }: ShellProps) {
   const { user, teamName } = useSignedIn()
   return (
@@ -60,6 +60,11 @@
         <NavLink href="/" pattern="/">
           项目
         </NavLink>
+        {user.role !== 'viewer' && (
+          <NavLink href="/trash" pattern="/trash">
+            回收站
+          </NavLink>
+        )}
         {user.role === 'admin' && (
           <NavLink href="/members" pattern="/members">
             成员
```

- [ ] **Step 7: 运行，确认通过**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test library.spec
```

预期：通过，显示 `3 passed`。

- [ ] **Step 8: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && pnpm e2e && git add -A && git commit -m "feat(web): 剧本列表、导入和回收站"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
