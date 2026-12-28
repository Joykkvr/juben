# Task 11: 页面框架、加入、项目列表和成员

> 第 11 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 11 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 在浏览器里打开主机给的链接，设置团队，建项目，生成邀请链接；同事打开链接填一次就进来，以后自动登录。

**怎么验证：** `pnpm e2e`，3 条，用真的浏览器和真的主机。

**Files:**

- Create: `apps/web/package.json` — 页面的依赖
- Create: `apps/web/tsconfig.json` — 这个包的 TypeScript 设置
- Create: `apps/web/index.html` — 页面外壳
- Create: `apps/web/public/icon.svg` — 图标
- Create: `apps/web/vite.config.ts` — 打包和开发时的转发
- Create: `apps/web/playwright.config.ts` — 浏览器测试的设置
- Create: `apps/web/src/env.d.ts` — 声明打包时写进页面的版本号
- Create: `apps/web/src/styles/tokens.css` — 颜色，深浅两套，沿用 Atelier
- Create: `apps/web/src/styles/index.css` — 全局样式
- Create: `apps/web/src/lib/api.ts` — 调用接口、统一提示错误
- Create: `apps/web/src/lib/cn.ts` — 合并样式类名
- Create: `apps/web/src/lib/files.ts` — 复制文字
- Create: `apps/web/src/lib/format.ts` — 日期和时间的写法
- Create: `apps/web/src/lib/me.ts` — 当前登录的人
- Create: `apps/web/src/lib/preferences.ts` — 深色还是浅色，只影响这台电脑
- Create: `apps/web/src/components/ui/button.tsx` — 按钮
- Create: `apps/web/src/components/ui/dialog.tsx` — 弹窗
- Create: `apps/web/src/components/ui/icon.tsx` — 图标
- Create: `apps/web/src/components/ui/input.tsx` — 输入框、下拉框、表单项
- Create: `apps/web/src/components/ui/menu.tsx` — 从按钮打开的菜单
- Create: `apps/web/src/components/avatar.tsx` — 人的头像
- Create: `apps/web/src/components/notice.tsx` — 整页的提示
- Create: `apps/web/src/components/ask.tsx` — 确认和填一行字的弹窗
- Create: `apps/web/src/components/shell.tsx` — 首页、成员、回收站共用的外框
- Create: `apps/web/src/pages/enter.tsx` — 首次设置和加入
- Create: `apps/web/src/pages/projects.tsx` — 首页：项目卡片
- Create: `apps/web/src/pages/members.tsx` — 成员页
- Create: `apps/web/src/app.tsx` — 网址对应哪个页面，没登录时去哪
- Create: `apps/web/src/main.tsx` — 页面入口
- Modify: `package.json:10,11,12,17,22`
- Modify: `apps/server/src/server.ts:1,3,25,26,48,60`
- Modify: `apps/server/src/main.ts:3,15-17,24`
- Test: `apps/web/e2e/host.ts` — 每条测试一台全新的主机和几个人的窗口
- Test: `apps/web/e2e/samples.ts` — 测试用的剧本
- Test: `apps/web/e2e/team.spec.ts` — 设置、邀请、停用、断开主机

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/client.ts
const createClient: (
  send: Send,
) => <P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
  route: Route<P, B, R>,
  ...[input]: Args<Input<P, B>>
) => Promise<z.output<R>>
class RequestError extends Error {
  readonly code: ErrorCode | 'offline'
  constructor(code: ErrorCode | 'offline', message: string)
}
function sendChecked(send: Send, path: string, init: RequestInit = {}): Promise<Response>
type Input<P extends z.ZodType, B extends z.ZodType> = Field<'params', z.input<P>> & Field<'body', z.input<B>>
type Args<I> = Empty extends I ? [input?: I] : [input: I]
type Send = (path: string, init: RequestInit) => Promise<Response>
type Empty = Record<never, never>
type Field<K extends string, V> = Empty extends V ? { [key in K]?: V } : { [key in K]: V }

// packages/contract/src/common.ts
const deviceName = label('电脑名', 60)
const personName = label('名字', 20)
const teamName = label('团队名', 40)
const ROLE_LABELS: Record<Role, string>
const roleSchema = z.enum(['admin', 'editor', 'viewer'])
type Role = 'admin' | 'editor' | 'viewer'
const projectName = label('项目名')

// packages/contract/src/routes.ts
const api: Record<
  | 'owner'
  | 'createMember'
  | 'join'
  | 'createProject'
  | 'createScript'
  | 'members'
  | 'me'
  | 'projects'
  | 'renameProject'
  | 'trashProject'
  | 'restore'
  | 'updateMember'
  | 'inviteMember'
  | 'revokeDevice',
  Route
>
type Me = {
  user: { id: string; name: string; color: string; role: 'admin' | 'editor' | 'viewer' }
  teamName: string
  version: string
}
const healthSchema = z.object({ hostId: z.string(), teamName: z.string().nullable(), version: z.string() })
const paths: {
  health: string
  collab: string
  assets: string
  asset: (id: string) => string
  thumbnail: (id: string) => string
  excel: (scriptId: string) => string
}
type Person = { id: string; name: string; color: string }
type Invite = { links: string[]; expiresAt: string }
type Member = {
  id: string
  name: string
  color: string
  role: 'admin' | 'editor' | 'viewer'
  isOwner: boolean
  disabled: boolean
  inviteExpiresAt: string | null
  devices: { id: string; name: string; lastSeenAt: string }[]
}
type Project = { id: string; name: string; scriptCount: number; updatedAt: string }
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/web/e2e/host.ts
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
const test: TestType<{ host: Host }>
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

// apps/web/src/components/avatar.tsx
const Avatar: ({ person }: { person: Pick<Person, 'name' | 'color'> }) => JSX.Element

// apps/web/src/components/notice.tsx
const Notice: ({ title, children }: { title: string; children?: ReactNode }) => JSX.Element

// apps/web/src/components/shell.tsx
function UserMenu(): JSX.Element
function Shell({ title, actions, children }: ShellProps): JSX.Element
function ListState({ query, isEmpty, empty, children }: ListStateProps): ReactNode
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
type ButtonProps = ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }
function Button({ className, variant, size, asChild, ...props }: ButtonProps): JSX.Element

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
const Input: ({ className, ...props }: ComponentProps<'input'>) => JSX.Element
function Field({ label, error, children }: FieldProps): JSX.Element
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
const MenuCheck: ({ children, ...props }: ComponentProps<typeof Primitive.CheckboxItem>) => JSX.Element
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
const request: (path: string, init?: RequestInit) => Promise<Response>
const messageOf: (error: unknown) => string
const queryClient: QueryClient
function useAction(): { run: (work: () => Promise<unknown>) => void; isPending: boolean }

// apps/web/src/lib/cn.ts
const cn: (...inputs: ClassValue[]) => string

// apps/web/src/lib/files.ts
function copyText(text: string): boolean

// apps/web/src/lib/format.ts
const formatDateTime: (iso: string) => string

// apps/web/src/lib/me.ts
const useSignedIn: () => Me

// apps/web/src/lib/preferences.ts
const usePreferences: UseBoundStore<StoreApi<Preferences>>
interface Preferences {
  theme: 'system' | 'light' | 'dark'
}
```

- 命令：`pnpm dev` 同时启动主机和页面；`pnpm build` 打包页面，由主机提供；`pnpm e2e` 打包后跑全部浏览器测试。
- 页面里引用 `apps/web/src` 下的文件写 `@/…`。

---

- [ ] **Step 1: 建页面包，装依赖**

开发时页面由 Vite 提供，在 5193 端口，接口和协作转给 5190 端口的主机。正式使用时页面由主机提供，只有一个端口。浏览器测试在这台电脑上用装好的 Chrome，不另外下载。

新建 `apps/web/package.json`：

```json
{
  "name": "@juben/web",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "dependencies": {
    "@hocuspocus/provider": "4.11.0",
    "@hookform/resolvers": "7.0.37",
    "@hugeicons/core-free-icons": "4.5.2",
    "@hugeicons/react": "1.1.11",
    "@juben/contract": "workspace:*",
    "@juben/script": "workspace:*",
    "@radix-ui/react-dialog": "1.3.8",
    "@radix-ui/react-dropdown-menu": "2.3.3",
    "@radix-ui/react-slot": "1.5.6",
    "@tanstack/react-query": "5.109.0",
    "@tiptap/core": "3.35.3",
    "@tiptap/extension-collaboration": "3.35.3",
    "@tiptap/extension-collaboration-caret": "3.35.3",
    "@tiptap/pm": "3.35.3",
    "@tiptap/y-tiptap": "3.3.3",
    "class-variance-authority": "0.7.1",
    "clsx": "2.1.1",
    "lib0": "0.2.121",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "react-hook-form": "7.94.0",
    "sonner": "2.0.8",
    "tailwind-merge": "3.7.3",
    "wouter": "3.13.0",
    "y-protocols": "1.0.7",
    "yjs": "13.6.33",
    "zod": "4.6.7",
    "zustand": "5.1.1"
  },
  "devDependencies": {
    "@playwright/test": "1.66.1",
    "@tailwindcss/vite": "4.3.5",
    "@types/react": "19.3.4",
    "@types/react-dom": "19.3.0",
    "@vitejs/plugin-react": "6.4.0",
    "tailwindcss": "4.3.5",
    "tw-animate-css": "1.5.0"
  }
}
```

新建 `apps/web/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "types": ["vite/client", "node"],
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["src", "test", "e2e", "vite.config.ts", "playwright.config.ts"]
}
```

新建 `apps/web/index.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>剧本</title>
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

新建 `apps/web/public/icon.svg`：

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="7" fill="#1f1f1f" />
  <path d="M8 10h16M8 16h10M8 22h13" stroke="#fff" stroke-width="2.6" stroke-linecap="round" />
</svg>
```

新建 `apps/web/vite.config.ts`：

```ts
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string
}
const host = 'http://127.0.0.1:5190'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // 页面在内网打开，下载一次就一直用缓存，不用拆成几个文件。
  build: { target: 'chrome130', chunkSizeWarningLimit: 2000 },
  server: {
    port: 5193,
    strictPort: true,
    // 开发时页面由 Vite 提供，接口和协作转给主机。Host 保持不变，主机才能核对来源。
    proxy: { '/api': { target: host }, '/health': { target: host }, '/collab': { target: host, ws: true } },
  },
})
```

新建 `apps/web/playwright.config.ts`：

```ts
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    // 本机直接用装好的 Chrome，不用另外下载浏览器；GitHub 上用 Playwright 自带的。
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    viewport: { width: 1360, height: 820 },
    locale: 'zh-CN',
    trace: 'retain-on-failure',
  },
})
```

新建 `apps/web/src/env.d.ts`：

```ts
/** 页面自己的版本，打包时写进去。 */
declare const __APP_VERSION__: string
```

修改 `package.json`：

```diff
--- a/package.json
+++ b/package.json
@@ -8,18 +8,23 @@
     "node": ">=24.0.0"
   },
   "scripts": {
+    "dev": "concurrently -k -n 主机,页面 -c blue,green \"pnpm dev:host\" \"pnpm dev:web\"",
     "dev:host": "node --watch apps/server/src/main.ts --data .data --owner-key dev",
+    "dev:web": "pnpm --filter @juben/web exec vite",
     "start": "node apps/server/src/main.ts",
+    "build": "pnpm --filter @juben/web exec vite build",
     "db:generate": "pnpm --filter @juben/server exec prisma generate",
     "typecheck": "pnpm -r --parallel exec tsc -p .",
     "lint": "eslint . && prettier --check .",
     "format": "eslint --fix . && prettier --write .",
     "test": "vitest run",
+    "e2e": "pnpm build && pnpm --filter @juben/web exec playwright test",
     "prepare": "husky && pnpm db:generate"
   },
   "devDependencies": {
     "@eslint/js": "10.0.1",
     "@types/node": "24.19.5",
+    "concurrently": "10.1.0",
     "eslint": "10.17.0",
     "eslint-plugin-react-hooks": "7.1.1",
     "husky": "9.1.7",
```

运行：

```bash
pnpm install
```

预期：最后一行以 `Done in` 开头。

- [ ] **Step 2: 写测试**

`host.ts` 给每条测试开一台全新的主机，`member()` 得到一个已经加入的同事的窗口。测试结束时检查页面有没有报错。

新建 `apps/web/e2e/host.ts`：

```ts
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { api, createClient } from '@juben/contract'
import type { Role } from '@juben/contract'
import { expect, test as base } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'

const MAIN = fileURLToPath(new URL('../../server/src/main.ts', import.meta.url))
export const OWNER_KEY = 'e2e'

/** 真实的主机程序，用临时文件夹存数据。每个测试各开一个，互不影响。 */
export class Host {
  url = ''
  /** 页面里没有处理的错误，包括被安全策略拦下的脚本。测试结束时必须是空的。 */
  readonly problems: string[] = []
  private readonly browser: Browser
  private readonly dir: string
  private child: ChildProcess | null = null
  private ownerPage: Promise<Person> | null = null

  constructor(browser: Browser, dir: string) {
    this.browser = browser
    this.dir = dir
  }

  /** 重启时沿用原来的端口，和真实情况一样。 */
  async start(): Promise<void> {
    const port = this.url ? new URL(this.url).port : '0'
    const child = spawn(process.execPath, [MAIN, '--data', this.dir, '--port', port, '--owner-key', OWNER_KEY])
    this.child = child
    this.url = await new Promise<string>((done, fail) => {
      let output = ''
      const read = (chunk: Buffer) => {
        output += String(chunk)
        const found = /(http:\/\/127\.0\.0\.1:\d+)\/owner/.exec(output)
        if (found) done(found[1]!)
      }
      child.stdout.on('data', read)
      child.stderr.on('data', read)
      child.once('exit', () => fail(new Error(`主机没有启动：${output}`)))
    })
  }

  /** 默认直接杀掉进程，相当于程序崩溃。 */
  async stop(signal: NodeJS.Signals = 'SIGKILL'): Promise<void> {
    const child = this.child
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    await new Promise((done) => {
      child.once('exit', done)
      child.kill(signal)
    })
  }

  /** 让主机卡住，连接不断开。Windows 做不到。 */
  pause(): void {
    this.child!.kill('SIGSTOP')
  }

  resume(): void {
    this.child!.kill('SIGCONT')
  }

  /** 一个全新的浏览器环境，还没有加入。 */
  async stranger(): Promise<Person> {
    const context = await this.browser.newContext({ baseURL: this.url })
    const call = createClient(async (path, init) => {
      const reply = await context.request.fetch(path, {
        method: init.method!,
        headers: { ...(init.headers as Record<string, string>), origin: this.url },
        ...(init.body ? { data: init.body as string } : {}),
      })
      return new Response(new Uint8Array(await reply.body()), { status: reply.status() })
    })
    const page = await context.newPage()
    page.on('pageerror', (error) => this.problems.push(error.message))
    page.on('console', (message) => {
      // 断网和主机重启时，浏览器自己会报连不上，这是预期的。
      const expected = /^(Failed to load resource|WebSocket connection)/.test(message.text())
      if (message.type() === 'error' && !expected) this.problems.push(message.text())
    })
    return { page, call }
  }

  owner(): Promise<Person> {
    this.ownerPage ??= this.stranger().then(async (person) => {
      const setup = { teamName: '青禾', name: '老张' }
      await person.call(api.owner, { body: { key: OWNER_KEY, deviceName: '主机', setup } })
      return person
    })
    return this.ownerPage
  }

  async member(name: string, role: Role = 'editor'): Promise<Person> {
    const owner = await this.owner()
    const invite = await owner.call(api.createMember, { body: { name, role } })
    const person = await this.stranger()
    await person.call(api.join, { body: { code: invite.links[0]!.split('#')[1]!, deviceName: `${name}的电脑` } })
    return person
  }

  async script(markdown: string, title = '出游'): Promise<string> {
    const owner = await this.owner()
    const project = await owner.call(api.createProject, { body: { name: '线上出游远行' } })
    return (await owner.call(api.createScript, { body: { projectId: project.id, title, markdown } })).id
  }
}

export interface Person {
  page: Page
  call: ReturnType<typeof createClient>
}

export const test = base.extend<{ host: Host }>({
  host: async ({ browser }, use) => {
    const dir = await mkdtemp(join(tmpdir(), 'juben-e2e-'))
    const host = new Host(browser, dir)
    await host.start()
    await use(host)
    expect(host.problems).toEqual([])
    await host.stop()
    // Windows 上程序刚退出时文件可能还占着，多试几次。
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  },
})
export { expect }
```

新建 `apps/web/e2e/samples.ts`：

```ts
import { readFile } from 'node:fs/promises'

/** 三份六格剧本，只有格式是真的，说明见 packages/script/test/story.ts。 */
export const fixture = (no: 1 | 2 | 3): Promise<string> =>
  readFile(new URL(`../../../packages/script/test/fixtures/${no}.md`, import.meta.url), 'utf8')

/** 几镜的小剧本，画面分别是「甲」「乙」「丙」……，每镜 3 秒。 */
export const small = (...groups: string[]): string =>
  groups
    .map((names, i) => {
      const shots = [...names].map((name, no) => `**${no + 1}（3s）**\n${name}\n镜头：固定\n音效：安静`)
      return `## ${'ABCDEF'[i]} · 第${i + 1}格\n\n${shots.join('\n\n')}`
    })
    .join('\n\n---\n\n')
```

新建 `apps/web/e2e/team.spec.ts`：

```ts
import { api } from '@juben/contract'
import { expect, OWNER_KEY, test } from './host.ts'
import { small } from './samples.ts'

test('第一次设置团队，邀请同事，同事打开链接就进来', async ({ host }) => {
  const { page: owner } = await host.stranger()
  await owner.goto(`/owner#${OWNER_KEY}`)
  await owner.getByLabel('团队名').fill('青禾')
  await owner.getByRole('button', { name: '开始使用' }).click()
  await expect(owner.getByRole('alert')).toHaveText('名字不能为空')
  await owner.getByLabel('你的名字').fill('老张')
  await owner.getByRole('button', { name: '开始使用' }).click()

  await owner.getByRole('link', { name: '成员' }).click()
  await owner.getByRole('button', { name: '邀请成员' }).click()
  await owner.getByLabel('名字').fill('小林')
  await owner.getByRole('button', { name: '生成邀请链接' }).click()
  const link = new URL(await owner.getByLabel('邀请链接').first().inputValue())
  await owner.getByRole('button', { name: '复制' }).first().click()
  await expect(owner.getByText('已复制')).toBeVisible()

  const { page: colleague } = await host.stranger()
  await colleague.goto(link.pathname + link.hash)
  await expect(colleague.getByRole('heading')).toHaveText('加入「青禾」')
  await colleague.getByRole('button', { name: '加入' }).click()
  await expect(colleague.getByRole('button', { name: '新建项目' })).toBeVisible()

  // 同一个链接第二次就不能用了。
  const { page: other } = await host.stranger()
  await other.goto(link.pathname + link.hash)
  await other.getByRole('button', { name: '加入' }).click()
  await expect(other.getByText('这个邀请码已经用过了')).toBeVisible()
})

test('只读的人看不到会改内容的入口', async ({ host }) => {
  await host.script(small('甲'))
  const { page } = await host.member('观众', 'viewer')
  await page.goto('/')
  await expect(page.getByText('1 份剧本')).toBeVisible()
  await expect(page.getByRole('button', { name: '新建项目' })).toBeHidden()
  await expect(page.getByRole('link', { name: '回收站' })).toBeHidden()
  await page.goto('/members')
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
})

test('主机没开时说清楚，开了以后能重试', async ({ host }) => {
  const { page } = await host.member('小林')
  // 页面文件先打开过，再让接口连不上。
  await page.route('**/api/me', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '连不上主机' })).toBeVisible()
  await page.unroute('**/api/me')
  await page.getByRole('button', { name: '再试一次' }).click()
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
  expect(await host.owner().then(({ call }) => call(api.members))).toHaveLength(2)
})
```

- [ ] **Step 3: 运行，确认失败**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test team.spec
```

预期：失败，打包时找不到 `/src/main.tsx`。

- [ ] **Step 4: 让主机提供页面**

页面文件不缓存，主机升级后刷新就是新版；带摘要的 `/assets` 可以一直缓存。加上内容安全策略，只允许运行主机自己的脚本。

修改 `apps/server/src/server.ts`：

```diff
--- a/apps/server/src/server.ts
+++ b/apps/server/src/server.ts
@@ -1,6 +1,9 @@
 import type { Server } from 'node:http'
-import { join } from 'node:path'
+import { existsSync } from 'node:fs'
+import { readFile } from 'node:fs/promises'
+import { join, resolve } from 'node:path'
 import { serve } from '@hono/node-server'
+import { serveStatic } from '@hono/node-server/serve-static'
 import { healthSchema, paths } from '@juben/contract'
 import { newId } from '@juben/script'
 import { Hono } from 'hono'
@@ -23,7 +26,16 @@
   hostname?: string
   ownerKey: string
   version: string
+  /** 页面文件所在的文件夹，开发时可以不填。 */
+  webDir?: string
 }
+
+const CONTENT_POLICY = [
+  "default-src 'self'",
+  "img-src 'self' blob: data:",
+  "style-src 'self' 'unsafe-inline'",
+  "frame-ancestors 'none'",
+].join('; ')
 
 export async function startServer(options: ServerOptions) {
   const database = await openDatabase(options.dataDir)
@@ -46,6 +58,12 @@
 
     const app = new Hono<Env>()
     handleErrors(app)
+    app.use(async (c, next) => {
+      await next()
+      c.header('Content-Security-Policy', CONTENT_POLICY)
+      c.header('Referrer-Policy', 'same-origin')
+      c.header('X-Content-Type-Options', 'nosniff')
+    })
     app.get(paths.health, async (c) =>
       c.json(
         healthSchema.parse({ hostId, teamName: await readSetting(db, SETTINGS.teamName), version: options.version }),
@@ -58,6 +76,19 @@
     scriptRoutes(app, services)
     assetRoutes(app, services)
     app.all('/api/*', (c) => c.json({ error: { code: 'not_found', message: '没有这个接口' } }, 404))
+
+    if (options.webDir && existsSync(join(options.webDir, 'index.html'))) {
+      const root = resolve(options.webDir)
+      app.use('/assets/*', async (c, next) => {
+        await next()
+        if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable')
+      })
+      app.use(serveStatic({ root }))
+      // 其他地址都交给页面自己处理。不缓存，主机升级后刷新就是新版。
+      app.get('*', async (c) =>
+        c.html(await readFile(join(root, 'index.html'), 'utf8'), 200, { 'Cache-Control': 'no-cache' }),
+      )
+    }
 
     const server = await new Promise<Server>((done, fail) => {
       const listening = serve({ fetch: app.fetch, port, hostname: options.hostname ?? '0.0.0.0' }, (info) => {
```

修改 `apps/server/src/main.ts`：

```diff
--- a/apps/server/src/main.ts
+++ b/apps/server/src/main.ts
@@ -1,6 +1,7 @@
 import { readFileSync } from 'node:fs'
 import { homedir } from 'node:os'
 import { join } from 'node:path'
+import { fileURLToPath } from 'node:url'
 import { parseArgs } from 'node:util'
 import { newSecret } from './auth/secrets.ts'
 import { startServer } from './server.ts'
@@ -12,9 +13,8 @@
     'owner-key': { type: 'string', default: newSecret() },
   },
 })
-const { version } = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
-  version: string
-}
+const root = (path: string) => fileURLToPath(new URL(path, import.meta.url))
+const { version } = JSON.parse(readFileSync(root('../../../package.json'), 'utf8')) as { version: string }
 
 try {
   const server = await startServer({
@@ -22,6 +22,7 @@
     port: Number(values.port),
     ownerKey: values['owner-key'],
     version,
+    webDir: root('../../web/dist'),
   })
   console.log(`主机已启动，数据在 ${values.data}`)
   console.log(`在这台电脑上打开：http://127.0.0.1:${server.port}/owner#${values['owner-key']}`)
```

- [ ] **Step 5: 写样式**

颜色沿用 Atelier，深浅两套，默认跟随系统。

新建 `apps/web/src/styles/tokens.css`：

```css
/* 配色沿用 Atelier，左边是浅色，右边是深色。默认跟随系统，手动选择时由 data-theme 决定。 */
:root {
  color-scheme: light dark;
  --background: light-dark(#f2f2f3, #0a0a0b);
  --foreground: light-dark(#111112, #ededef);
  --panel: light-dark(#ffffff, #111113);
  --card: light-dark(#ffffff, #18181b);
  --secondary: light-dark(#e9e9eb, #26262a);
  --muted-foreground: light-dark(#5e5e63, #98989e);
  --primary: light-dark(oklch(from #d4f53c 0.5 c h), #d4f53c);
  --primary-foreground: light-dark(#ffffff, #0a0a0b);
  --destructive: light-dark(#b04a4a, #e5534b);
  --warning: light-dark(#8f6420, #f2a33a);
  --success: light-dark(#3f7030, #52ab69);
  --border: light-dark(rgb(0 0 0 / 0.1), rgb(255 255 255 / 0.1));
  --input: light-dark(rgb(0 0 0 / 0.18), rgb(255 255 255 / 0.18));
  --scrim: light-dark(rgb(0 0 0 / 0.4), rgb(0 0 0 / 0.62));
  --float: light-dark(0 4px 16px rgb(0 0 0 / 0.1), 0 4px 16px rgb(0 0 0 / 0.5));
}
:root[data-theme='light'] {
  color-scheme: light;
}
:root[data-theme='dark'] {
  color-scheme: dark;
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-panel: var(--panel);
  --color-card: var(--card);
  --color-secondary: var(--secondary);
  --color-muted-foreground: var(--muted-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-destructive: var(--destructive);
  --color-warning: var(--warning);
  --color-success: var(--success);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-scrim: var(--scrim);
  --shadow-float: var(--float);
  --radius-md: 8px;
  --radius-lg: 12px;
  --font-sans: system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
```

新建 `apps/web/src/styles/index.css`：

```css
@import 'tailwindcss';
@import 'tw-animate-css';
@import './tokens.css';

@layer base {
  * {
    border-color: var(--border);
  }
  html,
  body,
  #root {
    height: 100%;
  }
  body {
    background: var(--background);
    color: var(--foreground);
    font-family: var(--font-sans);
    font-size: 14px;
    -webkit-font-smoothing: antialiased;
  }
  button:not(:disabled) {
    cursor: pointer;
  }
  :focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 1px;
  }
}
```

- [ ] **Step 6: 写调用接口和几个小工具**

任何请求发现登录失效，都回到「还没有加入」的页面。复制文字借用一个看不见的输入框，因为页面从内网 HTTP 打开时，浏览器禁用新的剪贴板接口。

新建 `apps/web/src/lib/api.ts`：

```ts
import { api, createClient, RequestError, sendChecked } from '@juben/contract'
import type { Me } from '@juben/contract'
import { MutationCache, QueryCache, QueryClient, useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'

const send = (path: string, init: RequestInit) => fetch(path, init)
export const call = createClient(send)
export const request = (path: string, init?: RequestInit) => sendChecked(send, path, init)

export const messageOf = (error: unknown): string =>
  error instanceof RequestError ? error.message : '出错了，请再试一次'

/** 任何请求发现登录失效，都回到「还没有加入」的页面。 */
function onError(error: unknown): void {
  if (error instanceof RequestError && error.code === 'unauthorized') queryClient.setQueryData(['me'], null)
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({
    onError: (error) => {
      onError(error)
      toast.error(messageOf(error))
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      retry: (count, error) => error instanceof RequestError && error.code === 'offline' && count < 2,
    },
    mutations: { onSuccess: () => queryClient.invalidateQueries() },
  },
})

/** 还没登录时是 null。 */
export const useMe = () =>
  useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: () =>
      call(api.me).catch((error: unknown) => {
        if (error instanceof RequestError && error.code === 'unauthorized') return null
        throw error
      }),
  })

/** 执行一个操作。出错时弹提示，成功后刷新页面上的数据。 */
export function useAction() {
  const { mutate, isPending } = useMutation({ mutationFn: (work: () => Promise<unknown>) => work() })
  return { run: (work: () => Promise<unknown>) => mutate(work), isPending }
}
```

新建 `apps/web/src/lib/cn.ts`：

```ts
import { clsx } from 'clsx'
import type { ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs))
```

新建 `apps/web/src/lib/files.ts`：

```ts
/**
 * 复制文字。页面从内网 HTTP 打开时，浏览器禁用新的剪贴板接口，所以借一个看不见的输入框来复制。
 * 弹窗会把焦点锁在自己里面，所以输入框要放进弹窗。
 */
export function copyText(text: string): boolean {
  const parent = document.activeElement?.closest('[role=dialog]') ?? document.body
  const area = document.createElement('textarea')
  area.value = text
  area.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
  parent.append(area)
  area.select()
  const copied = document.execCommand('copy')
  area.remove()
  return copied
}
```

新建 `apps/web/src/lib/format.ts`：

```ts
const DAY = { month: 'numeric', day: 'numeric' } as const
const CLOCK = { hour: '2-digit', minute: '2-digit', hour12: false } as const
const dateTime = new Intl.DateTimeFormat('zh-CN', { ...DAY, ...CLOCK })
const date = new Intl.DateTimeFormat('zh-CN', DAY)

export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso))
export const formatDate = (iso: string): string => date.format(new Date(iso))
```

新建 `apps/web/src/lib/me.ts`：

```ts
import type { Me } from '@juben/contract'
import { createContext, useContext } from 'react'

/** 登录后的页面都在它里面，所以取的时候一定有值。 */
export const MeContext = createContext<Me | null>(null)
export const useSignedIn = (): Me => useContext(MeContext)!
```

新建 `apps/web/src/lib/preferences.ts`：

```ts
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface Preferences {
  theme: 'system' | 'light' | 'dark'
}

/** 只影响自己这台电脑的设置。 */
export const usePreferences = create(persist<Preferences>(() => ({ theme: 'system' }), { name: 'juben:preferences' }))

const applyTheme = ({ theme }: Preferences) => {
  document.documentElement.dataset.theme = theme
}
applyTheme(usePreferences.getState())
usePreferences.subscribe(applyTheme)
```

- [ ] **Step 7: 写基础组件**

用的是和 Atelier 相同的 Radix 底层，只留这个应用用得到的部分。

新建 `apps/web/src/components/ui/button.tsx`：

```tsx
import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn.ts'

const button = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-45',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
        secondary: 'border border-input hover:bg-secondary',
        ghost: 'hover:bg-secondary',
        destructive: 'bg-destructive text-white hover:bg-destructive/90',
      },
      size: { md: 'h-9 px-4 text-sm', sm: 'h-8 px-2.5 text-[13px]', icon: 'size-8' },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }

export function Button({ className, variant, size, asChild, ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button'
  return <Component type="button" className={cn(button({ variant, size }), className)} {...props} />
}
```

新建 `apps/web/src/components/ui/dialog.tsx`：

```tsx
import { Cancel01Icon } from '@hugeicons/core-free-icons'
import * as Primitive from '@radix-ui/react-dialog'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { Button } from './button.tsx'
import { Icon } from './icon.tsx'

interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  className?: string
  children?: ReactNode
}

export const Dialog = ({ open, onClose, title, description, className, children }: DialogProps) => (
  <Primitive.Root open={open} onOpenChange={(next) => !next && onClose()}>
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 bg-scrim data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <Primitive.Content
        aria-describedby={undefined}
        className={cn(
          'fixed top-1/2 left-1/2 z-50 grid max-h-[85vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 overflow-auto rounded-lg border bg-card p-5 shadow-float outline-none',
          className,
        )}
      >
        <div className="grid gap-1.5 pr-8">
          <Primitive.Title className="text-base font-semibold">{title}</Primitive.Title>
          {description && <div className="text-[13px] leading-relaxed text-muted-foreground">{description}</div>}
        </div>
        {children}
        <Primitive.Close asChild>
          <Button variant="ghost" size="icon" aria-label="关闭" className="absolute top-3 right-3">
            <Icon icon={Cancel01Icon} />
          </Button>
        </Primitive.Close>
      </Primitive.Content>
    </Primitive.Portal>
  </Primitive.Root>
)

export const DialogActions = ({ children }: { children: ReactNode }) => (
  <div className="flex justify-end gap-2">{children}</div>
)
```

新建 `apps/web/src/components/ui/icon.tsx`：

```tsx
import { HugeiconsIcon } from '@hugeicons/react'
import type { IconSvgElement } from '@hugeicons/react'

export const Icon = ({ icon, size = 16 }: { icon: IconSvgElement; size?: number }) => (
  <HugeiconsIcon icon={icon} size={size} strokeWidth={2} aria-hidden />
)
```

新建 `apps/web/src/components/ui/input.tsx`：

```tsx
import type { ComponentProps, ReactNode } from 'react'
import { useId } from 'react'
import { cn } from '@/lib/cn.ts'

const control =
  'w-full rounded-md border border-input bg-panel text-sm outline-none focus-visible:border-primary aria-invalid:border-destructive'

export const Input = ({ className, ...props }: ComponentProps<'input'>) => (
  <input className={cn(control, 'h-9 px-3', className)} {...props} />
)

export const Select = ({ className, ...props }: ComponentProps<'select'>) => (
  <select className={cn(control, 'h-9 px-2', className)} {...props} />
)

interface FieldProps {
  label: string
  error?: string | undefined
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined }) => ReactNode
}

/** 一个表单项：名称、控件、错误说明。 */
export function Field({ label, error, children }: FieldProps) {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': error ? `${id}-error` : undefined })}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
```

新建 `apps/web/src/components/ui/menu.tsx`：

```tsx
import * as Primitive from '@radix-ui/react-dropdown-menu'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

const surface = 'z-50 max-h-[70vh] min-w-40 overflow-auto rounded-lg border bg-card p-1 text-[13px] shadow-float'
const row =
  'flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 outline-none select-none data-highlighted:bg-secondary data-disabled:pointer-events-none data-disabled:opacity-45'

interface MenuProps {
  /** 点它打开菜单。 */
  trigger: ReactNode
  children: ReactNode
}

export function Menu({ trigger, children }: MenuProps) {
  return (
    <Primitive.Root modal={false}>
      <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content align="end" sideOffset={4} collisionPadding={8} className={surface}>
          {children}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  )
}

export const MenuItem = ({
  className,
  danger,
  ...props
}: ComponentProps<typeof Primitive.Item> & { danger?: boolean }) => (
  <Primitive.Item className={cn(row, danger && 'text-destructive', className)} {...props} />
)

export const MenuCheck = ({ children, ...props }: ComponentProps<typeof Primitive.CheckboxItem>) => (
  // 勾选后不关菜单，方便一次开关好几项。
  <Primitive.CheckboxItem className={cn(row, 'pl-7')} onSelect={(event) => event.preventDefault()} {...props}>
    <Primitive.ItemIndicator className="absolute left-3">✓</Primitive.ItemIndicator>
    {children}
  </Primitive.CheckboxItem>
)

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <Primitive.Label className="px-2.5 py-1.5 text-xs text-muted-foreground">{children}</Primitive.Label>
)
```

- [ ] **Step 8: 写头像、提示、问答弹窗和页面外框**

新建 `apps/web/src/components/avatar.tsx`：

```tsx
import type { Person } from '@juben/contract'

export const Avatar = ({ person }: { person: Pick<Person, 'name' | 'color'> }) => (
  <span
    title={person.name}
    style={{ background: person.color }}
    className="grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold text-white"
  >
    {person.name.slice(0, 1)}
  </span>
)
```

新建 `apps/web/src/components/notice.tsx`：

```tsx
import type { ReactNode } from 'react'

/** 整页只说一件事：还没加入、连不上、已删除。 */
export const Notice = ({ title, children }: { title: string; children?: ReactNode }) => (
  <main className="grid h-full place-items-center p-6">
    <div className="grid w-full max-w-sm justify-items-start gap-4 text-sm leading-relaxed">
      <h1 className="text-lg font-semibold">{title}</h1>
      {children}
    </div>
  </main>
)
```

新建 `apps/web/src/components/ask.tsx`：

```tsx
import { zodResolver } from '@hookform/resolvers/zod'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { create } from 'zustand'
import { Button } from './ui/button.tsx'
import { Dialog, DialogActions } from './ui/dialog.tsx'
import { Field, Input } from './ui/input.tsx'

interface Question {
  title: string
  description?: ReactNode
  /** 有 text 时要填一行字，没有就只是确认。 */
  text?: { label: string; initial?: string; schema: z.ZodType<string, string> }
  action: string
  danger?: boolean
  answer: (value: string | null) => void
}

const useQuestion = create<{ current: Question | null }>(() => ({ current: null }))

const ask = (question: Omit<Question, 'answer'>) =>
  new Promise<string | null>((resolve) => {
    const answer = (value: string | null) => {
      useQuestion.setState({ current: null })
      resolve(value)
    }
    useQuestion.setState({ current: { ...question, answer } })
  })

/** 弹窗问一行字，取消时返回 null。 */
export const askText = (question: Omit<Question, 'answer' | 'danger'> & Required<Pick<Question, 'text'>>) =>
  ask(question)

/** 弹窗确认一个不容易挽回的操作。 */
export const askConfirm = async (question: Omit<Question, 'answer' | 'text'>): Promise<boolean> =>
  (await ask(question)) !== null

/** 放在页面最外层一次，上面两个函数用它显示弹窗。 */
export function Asker() {
  const question = useQuestion((state) => state.current)
  return question && <QuestionDialog question={question} />
}

function QuestionDialog({ question: { title, description, text, action, danger, answer } }: { question: Question }) {
  const form = useForm({
    resolver: zodResolver(z.object({ value: text?.schema ?? z.string() })),
    defaultValues: { value: text?.initial ?? '' },
  })
  return (
    <Dialog open onClose={() => answer(null)} title={title} description={description}>
      <form className="grid gap-4" onSubmit={form.handleSubmit(({ value }) => answer(value))}>
        {text && (
          <Field label={text.label} error={form.formState.errors.value?.message}>
            {(props) => (
              <Input {...props} {...form.register('value')} autoFocus onFocus={(event) => event.target.select()} />
            )}
          </Field>
        )}
        <DialogActions>
          <Button onClick={() => answer(null)}>取消</Button>
          <Button type="submit" variant={danger ? 'destructive' : 'primary'}>
            {action}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
```

新建 `apps/web/src/components/shell.tsx`：

```tsx
import type { ReactNode } from 'react'
import { Link, useRoute } from 'wouter'
import { cn } from '@/lib/cn.ts'
import { useSignedIn } from '@/lib/me.ts'
import { usePreferences } from '@/lib/preferences.ts'
import { Avatar } from './avatar.tsx'
import { Menu, MenuCheck, MenuLabel } from './ui/menu.tsx'

const THEMES = { system: '跟随系统', light: '浅色', dark: '深色' } as const

export function UserMenu() {
  const { user } = useSignedIn()
  const theme = usePreferences((state) => state.theme)
  return (
    <Menu
      trigger={
        <button type="button" aria-label={`${user.name}，外观设置`} className="rounded-full">
          <Avatar person={user} />
        </button>
      }
    >
      <MenuLabel>{user.name} · 外观</MenuLabel>
      {(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((name) => (
        <MenuCheck key={name} checked={theme === name} onCheckedChange={() => usePreferences.setState({ theme: name })}>
          {THEMES[name]}
        </MenuCheck>
      ))}
    </Menu>
  )
}

function NavLink({ href, pattern, children }: { href: string; pattern: string; children: string }) {
  const [active] = useRoute(pattern)
  return (
    <Link
      href={href}
      className={cn(
        'rounded-md px-3 py-1.5 text-sm hover:bg-secondary',
        active ? 'font-medium' : 'text-muted-foreground',
      )}
    >
      {children}
    </Link>
  )
}

interface ShellProps {
  title: ReactNode
  actions?: ReactNode
  children: ReactNode
}

/** 首页、成员共用的外框。剧本页自己排版，不用它。 */
export function Shell({ title, actions, children }: ShellProps) {
  const { user, teamName } = useSignedIn()
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-13 shrink-0 items-center gap-1 border-b bg-panel px-4">
        <span className="mr-4 font-semibold">{teamName}</span>
        <NavLink href="/" pattern="/">
          项目
        </NavLink>
        {user.role === 'admin' && (
          <NavLink href="/members" pattern="/members">
            成员
          </NavLink>
        )}
        <div className="ml-auto">
          <UserMenu />
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-5xl px-6 py-8">
          <div className="mb-6 flex min-h-9 flex-wrap items-center gap-3">
            <h1 className="flex min-w-0 items-center gap-2 text-xl font-semibold">{title}</h1>
            <div className="ml-auto flex items-center gap-2">{actions}</div>
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}

interface ListStateProps {
  query: { isPending: boolean; isError: boolean; refetch: () => unknown }
  isEmpty: boolean
  empty: ReactNode
  children: ReactNode
}

/** 列表的三种情况：正在打开、读取失败、没有内容。 */
export function ListState({ query, isEmpty, empty, children }: ListStateProps) {
  if (query.isPending) return <p className="py-10 text-muted-foreground">正在打开…</p>
  if (query.isError) {
    return (
      <p className="py-10 text-muted-foreground">
        读取失败。
        <button type="button" className="underline" onClick={() => query.refetch()}>
          再试一次
        </button>
      </p>
    )
  }
  return isEmpty ? <div className="py-10 text-muted-foreground">{empty}</div> : children
}
```

- [ ] **Step 9: 写首次设置和加入**

新建 `apps/web/src/pages/enter.tsx`：

```tsx
import { zodResolver } from '@hookform/resolvers/zod'
import { api, deviceName, healthSchema, paths, personName, RequestError, teamName } from '@juben/contract'
import type { Me } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation } from 'wouter'
import { z } from 'zod'
import { Notice } from '@/components/notice.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Field, Input } from '@/components/ui/input.tsx'
import { call, messageOf, queryClient, request, useAction, useMe } from '@/lib/api.ts'

/** 给这台电脑起个默认名字，管理员在成员页靠它认是哪台。 */
function guessDevice(agent = navigator.userAgent): string {
  const system = agent.includes('Windows') ? 'Windows' : agent.includes('Mac') ? 'Mac' : '其他电脑'
  const browser = ['Edg', 'Firefox', 'Chrome', 'Safari'].find((name) => agent.includes(`${name}/`))
  return `${system} 上的 ${browser === 'Edg' ? 'Edge' : (browser ?? '浏览器')}`
}

/** 邀请码和本机钥匙放在 # 后面，浏览器不会把它发到服务器。 */
const secretFromUrl = () => decodeURIComponent(location.hash.slice(1))

function useEnter() {
  const [, navigate] = useLocation()
  return (me: Me) => {
    queryClient.setQueryData(['me'], me)
    navigate('/', { replace: true })
  }
}

const useHealth = () =>
  useQuery({
    queryKey: ['health'],
    queryFn: async () => healthSchema.parse(await (await request(paths.health)).json()),
  })

/** 同事打开邀请链接。 */
export function JoinPage() {
  const me = useMe()
  const health = useHealth()
  const enter = useEnter()
  const { run, isPending } = useAction()
  const form = useForm({
    resolver: zodResolver(z.object({ deviceName })),
    defaultValues: { deviceName: guessDevice() },
  })

  if (me.data) {
    return (
      <Notice title={`这台电脑已经以「${me.data.user.name}」的身份加入`}>
        <p className="text-muted-foreground">这个邀请链接没有用掉，可以发给别人，或在另一台电脑上打开。</p>
        <Button asChild variant="primary">
          <Link href="/">进入</Link>
        </Button>
      </Notice>
    )
  }
  const submit = form.handleSubmit((body) =>
    run(async () => enter(await call(api.join, { body: { ...body, code: secretFromUrl() } }))),
  )
  return (
    <Notice title={`加入${health.data?.teamName ? `「${health.data.teamName}」` : ''}`}>
      <form className="grid w-full gap-4" onSubmit={submit}>
        <Field label="给这台电脑起个名字" error={form.formState.errors.deviceName?.message}>
          {(props) => <Input {...props} {...form.register('deviceName')} />}
        </Field>
        <p className="text-muted-foreground">以后直接打开就能用，没有密码。</p>
        <Button type="submit" variant="primary" disabled={isPending}>
          加入
        </Button>
      </form>
    </Notice>
  )
}

const setupSchema = z.object({ teamName, name: personName })

/** 主机那台电脑打开启动时显示的链接。第一次用来设置团队，以后直接进入。 */
export function OwnerPage() {
  const health = useHealth()
  if (health.isPending) return <Notice title="正在打开…" />
  if (health.isError) return <Notice title="连不上主机">{messageOf(health.error)}</Notice>
  return health.data.teamName === null ? <Setup /> : <OwnerEntry />
}

function Setup() {
  const enter = useEnter()
  const { run, isPending } = useAction()
  const form = useForm({ resolver: zodResolver(setupSchema), defaultValues: { teamName: '', name: '' } })
  const submit = form.handleSubmit((setup) =>
    run(async () => enter(await call(api.owner, { body: { key: secretFromUrl(), deviceName: guessDevice(), setup } }))),
  )
  return (
    <Notice title="这台电脑当主机">
      <p className="text-muted-foreground">所有剧本都存在这台电脑上，你是第一位管理员。</p>
      <form className="grid w-full gap-4" onSubmit={submit}>
        <Field label="团队名" error={form.formState.errors.teamName?.message}>
          {(props) => <Input {...props} {...form.register('teamName')} autoFocus />}
        </Field>
        <Field label="你的名字" error={form.formState.errors.name?.message}>
          {(props) => <Input {...props} {...form.register('name')} />}
        </Field>
        <Button type="submit" variant="primary" disabled={isPending}>
          开始使用
        </Button>
      </form>
    </Notice>
  )
}

function OwnerEntry() {
  const enter = useEnter()
  const entry = useQuery({
    queryKey: ['owner-entry'],
    queryFn: () => call(api.owner, { body: { key: secretFromUrl(), deviceName: guessDevice() } }),
    staleTime: Infinity,
    retry: false,
  })
  const entered = useRef(false)
  useEffect(() => {
    if (!entry.data || entered.current) return
    entered.current = true
    enter(entry.data)
  }, [entry.data, enter])
  if (!entry.isError) return <Notice title="正在进入…" />
  return (
    <Notice title="进不去">
      <p>{entry.error instanceof RequestError ? entry.error.message : '出错了，请再试一次'}</p>
    </Notice>
  )
}
```

- [ ] **Step 10: 写项目列表和成员页**

项目卡片先不能点进去，下一个任务加上剧本列表。

新建 `apps/web/src/pages/projects.tsx`：

```tsx
import { Add01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, projectName } from '@juben/contract'
import type { Project } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Link } from 'wouter'
import { askText } from '@/components/ask.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Input } from '@/components/ui/input.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatDateTime } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'

export function ProjectsPage() {
  const canEdit = useSignedIn().user.role !== 'viewer'
  const [search, setSearch] = useState('')
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => call(api.projects) })
  const shown = (projects.data ?? []).filter(({ name }) => name.includes(search.trim()))
  const { run } = useAction()

  const create = async () => {
    const name = await askText({ title: '新建项目', text: { label: '项目名', schema: projectName }, action: '新建' })
    if (name) run(() => call(api.createProject, { body: { name } }))
  }

  return (
    <Shell
      title="项目"
      actions={
        <>
          <Input
            aria-label="搜索项目"
            placeholder="搜索"
            className="w-44"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {canEdit && (
            <Button variant="primary" onClick={create}>
              <Icon icon={Add01Icon} />
              新建项目
            </Button>
          )}
        </>
      }
    >
      <ListState
        query={projects}
        isEmpty={shown.length === 0}
        empty={search ? '没有找到这个名字的项目' : canEdit ? '还没有项目，先新建一个，剧本都放在项目里' : '还没有项目'}
      >
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
          {shown.map((project) => (
            <ProjectCard key={project.id} project={project} canEdit={canEdit} />
          ))}
        </ul>
      </ListState>
    </Shell>
  )
}

function ProjectCard({ project, canEdit }: { project: Project; canEdit: boolean }) {
  const { run } = useAction()
  const ref = { params: { id: project.id } }

  const rename = async () => {
    const name = await askText({
      title: '改项目名',
      text: { label: '项目名', initial: project.name, schema: projectName },
      action: '保存',
    })
    if (name) run(() => call(api.renameProject, { ...ref, body: { name } }))
  }
  const trash = () =>
    run(async () => {
      await call(api.trashProject, ref)
      toast('项目已放进回收站', {
        action: {
          label: '撤销',
          onClick: () => run(() => call(api.restore, { body: { type: 'project', id: project.id } })),
        },
      })
    })

  return (
    <li className="relative rounded-lg border bg-card hover:border-input">
      <Link href={`/projects/${project.id}`} className="grid gap-6 rounded-lg p-4">
        <span className="line-clamp-2 min-h-10 pr-8 font-medium">{project.name}</span>
        <span className="flex justify-between text-[13px] text-muted-foreground">
          <span>{project.scriptCount} 份剧本</span>
          <span>{formatDateTime(project.updatedAt)}</span>
        </span>
      </Link>
      {canEdit && (
        <div className="absolute top-2 right-2">
          <Menu
            trigger={
              <Button variant="ghost" size="icon" aria-label={`${project.name} 的更多操作`}>
                <Icon icon={MoreHorizontalIcon} />
              </Button>
            }
          >
            <MenuItem onSelect={rename}>改名</MenuItem>
            <MenuItem danger onSelect={trash}>
              删除
            </MenuItem>
          </Menu>
        </div>
      )}
    </li>
  )
}
```

新建 `apps/web/src/pages/members.tsx`：

```tsx
import { zodResolver } from '@hookform/resolvers/zod'
import { Add01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, personName, ROLE_LABELS, roleSchema } from '@juben/contract'
import type { Invite, Member, Role } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { askConfirm, askText } from '@/components/ask.tsx'
import { Avatar } from '@/components/avatar.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Field, Input, Select } from '@/components/ui/input.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { copyText } from '@/lib/files.ts'
import { formatDate, formatDateTime } from '@/lib/format.ts'

const roleOptions = roleSchema.options.map((role) => (
  <option key={role} value={role}>
    {ROLE_LABELS[role]}
  </option>
))

export function MembersPage() {
  const members = useQuery({ queryKey: ['members'], queryFn: () => call(api.members) })
  const [isAdding, setAdding] = useState(false)
  const [invite, setInvite] = useState<Invite | null>(null)
  return (
    <Shell
      title="成员"
      actions={
        <Button variant="primary" onClick={() => setAdding(true)}>
          <Icon icon={Add01Icon} />
          邀请成员
        </Button>
      }
    >
      <ListState query={members} isEmpty={false} empty={null}>
        <ul className="divide-y rounded-lg border bg-card">
          {members.data?.map((member) => (
            <MemberRow key={member.id} member={member} onInvite={setInvite} />
          ))}
        </ul>
      </ListState>
      {isAdding && <AddMember onClose={() => setAdding(false)} onInvite={setInvite} />}
      {invite && <InviteDialog invite={invite} onClose={() => setInvite(null)} />}
    </Shell>
  )
}

function statusOf({ disabled, inviteExpiresAt, devices }: Member): string {
  if (disabled) return '已停用'
  if (inviteExpiresAt) return `邀请 ${formatDate(inviteExpiresAt)} 前有效`
  return devices.length > 0 ? `${devices.length} 台电脑` : '还没加入，邀请已过期'
}

function MemberRow({ member, onInvite }: { member: Member; onInvite: (invite: Invite) => void }) {
  const { run } = useAction()
  const ref = { params: { id: member.id } }
  const update = (body: { name?: string; role?: Role; disabled?: boolean }) =>
    run(() => call(api.updateMember, { ...ref, body }))

  const rename = async () => {
    const name = await askText({
      title: '改名字',
      text: { label: '名字', initial: member.name, schema: personName },
      action: '保存',
    })
    if (name) update({ name })
  }
  const disable = async () => {
    const confirmed = await askConfirm({
      title: `停用「${member.name}」？`,
      description: '这个人的所有电脑立刻退出，写过的内容都保留。以后可以恢复。',
      action: '停用',
      danger: true,
    })
    if (confirmed) update({ disabled: true })
  }

  return (
    <li className="grid gap-2 px-4 py-3">
      <div className={cn('flex items-center gap-3', member.disabled && 'opacity-60')}>
        <Avatar person={member} />
        <span className="min-w-0 flex-1 truncate font-medium">{member.name}</span>
        <span className="text-[13px] text-muted-foreground">{statusOf(member)}</span>
        <Select
          aria-label={`${member.name} 的身份`}
          className="w-24"
          value={member.role}
          disabled={member.isOwner || member.disabled}
          onChange={(event) => update({ role: roleSchema.parse(event.target.value) })}
        >
          {roleOptions}
        </Select>
        <Menu
          trigger={
            <Button variant="ghost" size="icon" aria-label={`${member.name} 的更多操作`}>
              <Icon icon={MoreHorizontalIcon} />
            </Button>
          }
        >
          <MenuItem onSelect={rename}>改名</MenuItem>
          {member.disabled ? (
            <MenuItem onSelect={() => update({ disabled: false })}>恢复</MenuItem>
          ) : (
            <MenuItem onSelect={() => run(async () => onInvite(await call(api.inviteMember, ref)))}>
              再发一个邀请
            </MenuItem>
          )}
          {!member.isOwner && !member.disabled && (
            <MenuItem danger onSelect={disable}>
              停用
            </MenuItem>
          )}
        </Menu>
      </div>
      {member.devices.map((device) => (
        <div key={device.id} className="flex items-center gap-3 pl-10 text-[13px] text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">
            {device.name}，{formatDateTime(device.lastSeenAt)} 用过
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => run(() => call(api.revokeDevice, { params: { id: device.id } }))}
          >
            让它退出
          </Button>
        </div>
      ))}
    </li>
  )
}

function AddMember({ onClose, onInvite }: { onClose: () => void; onInvite: (invite: Invite) => void }) {
  const { run, isPending } = useAction()
  const form = useForm({
    resolver: zodResolver(api.createMember.body),
    defaultValues: { name: '', role: 'editor' as Role },
  })
  const submit = form.handleSubmit((body) =>
    run(async () => {
      onInvite(await call(api.createMember, { body }))
      onClose()
    }),
  )
  return (
    <Dialog open onClose={onClose} title="邀请成员">
      <form className="grid gap-4" onSubmit={submit}>
        <Field label="名字" error={form.formState.errors.name?.message}>
          {(props) => <Input {...props} {...form.register('name')} autoFocus />}
        </Field>
        <Field label="身份">
          {(props) => (
            <Select {...props} {...form.register('role')}>
              {roleOptions}
            </Select>
          )}
        </Field>
        <DialogActions>
          <Button onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={isPending}>
            生成邀请链接
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

function InviteDialog({ invite, onClose }: { invite: Invite; onClose: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      title="把链接发给同事"
      description={`在公司内网里用浏览器打开就能加入。只能用一次，${formatDateTime(invite.expiresAt)} 前有效。关掉这个窗口后看不到了，需要时可以再发一个。`}
    >
      {invite.links.length > 1 && (
        <p className="text-[13px] text-muted-foreground">这台主机有几个内网地址，第一个打不开时换下一个。</p>
      )}
      <ul className="grid gap-2">
        {invite.links.map((link) => (
          <li key={link} className="flex gap-2">
            <Input readOnly aria-label="邀请链接" value={link} onFocus={(event) => event.target.select()} />
            <Button
              onClick={() => (copyText(link) ? toast.success('已复制') : toast.error('复制失败，请手动选中复制'))}
            >
              复制
            </Button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
```

- [ ] **Step 11: 接到网址上**

新建 `apps/web/src/app.tsx`：

```tsx
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { Redirect, Route, Switch, useLocation } from 'wouter'
import { Asker } from './components/ask.tsx'
import { Notice } from './components/notice.tsx'
import { Button } from './components/ui/button.tsx'
import { messageOf, queryClient, useMe } from './lib/api.ts'
import { MeContext } from './lib/me.ts'
import { usePreferences } from './lib/preferences.ts'
import { JoinPage, OwnerPage } from './pages/enter.tsx'
import { MembersPage } from './pages/members.tsx'
import { ProjectsPage } from './pages/projects.tsx'

export function App() {
  const theme = usePreferences((state) => state.theme)
  return (
    <QueryClientProvider client={queryClient}>
      <Entry />
      <Asker />
      <Toaster position="bottom-center" theme={theme} />
    </QueryClientProvider>
  )
}

function Entry() {
  const [path] = useLocation()
  if (path === '/owner') return <OwnerPage />
  if (path === '/join') return <JoinPage />
  return <SignedIn />
}

function SignedIn() {
  const me = useMe()
  // 曾经登录成功过就继续显示，中途连不上由各个页面自己提示。
  if (me.data) {
    const { role } = me.data.user
    return (
      <MeContext value={me.data}>
        <Switch>
          <Route path="/" component={ProjectsPage} />
          {role === 'admin' && <Route path="/members" component={MembersPage} />}
          <Route>
            <Redirect to="/" replace />
          </Route>
        </Switch>
      </MeContext>
    )
  }
  if (me.isPending) return <Notice title="正在打开…" />
  if (me.isError) {
    return (
      <Notice title="连不上主机">
        <p className="text-muted-foreground">{messageOf(me.error)}</p>
        <Button variant="primary" onClick={() => me.refetch()}>
          再试一次
        </Button>
      </Notice>
    )
  }
  return (
    <Notice title="这台电脑还没有加入">
      <p className="text-muted-foreground">请管理员在「成员」页给你发一个邀请链接，用浏览器打开就能进来。</p>
    </Notice>
  )
}
```

新建 `apps/web/src/main.tsx`：

```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app.tsx'
import './styles/index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

- [ ] **Step 12: 运行，确认通过**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test team.spec
```

预期：通过，显示 `3 passed`。

- [ ] **Step 13: 打开看一眼**

打开 <http://localhost:5193/owner#dev>，填团队名和名字，建一个项目，再到「成员」页生成一个邀请链接。切换系统的深色和浅色，两种都要看得清。看完按 `Ctrl + C` 停掉。

运行：

```bash
pnpm dev
```

预期：终端里主机和页面两行都启动了，没有报错。

- [ ] **Step 14: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && pnpm e2e && git add -A && git commit -m "feat(web): 页面框架、加入、项目列表和成员"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
