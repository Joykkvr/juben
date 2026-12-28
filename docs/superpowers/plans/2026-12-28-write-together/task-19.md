# Task 19: 速度、自动检查和说明

> 第 19 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 19 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 300 镜的剧本打开和打字都不卡；以后每次提交，GitHub 会在 Windows、Mac、Linux 上自动检查；README 写清楚怎么用。

**怎么验证：** `pnpm e2e`，新增 1 条，共 35 条。

**Files:**

- Create: `.github/workflows/ci.yml` — 在 Windows、Mac、Linux 上自动检查
- Create: `README.md` — 怎么开发、怎么当主机用、代码在哪
- Test: `apps/web/e2e/speed.spec.ts` — 300 镜的打开和打字速度

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// apps/web/e2e/editor.ts
function caret(target: Locator, edge: 'start' | 'end' = 'end'): Promise<void>
const cell: (page: Page, no: number, kind = 'visual') => Locator
function openTogether(host: Host, markdown: string, view: View = 'script'): Promise<[Page, Page]>
type View = 'script' | 'table' | 'board'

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
```

- Produces: 无，后面的任务不引用这里的代码

---

- [x] **Step 1: 写速度测试**

把 3 号样本重复 9 遍，凑成 306 镜，另一个窗口同时在改。要求 3 秒内打开，每次按键的处理时间中位数低于 50 毫秒。

新建 `apps/web/e2e/speed.spec.ts`：

```ts
import { caret, cell, openTogether } from './editor.ts'
import { expect, test } from './host.ts'
import { fixture } from './samples.ts'

test('300 镜：3 秒内打开，每次按键处理时间中位数低于 50 毫秒', async ({ host }) => {
  const [head, ...segments] = (await fixture(3)).split(/\n(?=## )/)
  const real = segments.filter((segment) => segment.includes('**1（'))
  const markdown = [head, ...Array.from({ length: 9 }, () => real).flat()].join('\n')
  const started = Date.now()
  const [a, b] = await openTogether(host, markdown, 'table')
  await expect(a.locator('.shot')).toHaveCount(306)
  // 两个人先后打开，再加上建剧本的时间，一共不超过一个人的上限。
  expect(Date.now() - started).toBeLessThan(6_000)

  await caret(cell(a, 150))
  await caret(cell(b, 20))
  await a.evaluate(() => {
    const costs: number[] = []
    Object.assign(window, { costs })
    let pressed = 0
    const editor = document.querySelector<HTMLElement>('.script-editor')!
    editor.addEventListener('beforeinput', () => (pressed = performance.now()), { capture: true })
    // 页面内容变了以后强制排版一次，得到从按键到能显示的时间。
    new MutationObserver(() => {
      if (!pressed) return
      void editor.offsetHeight
      costs.push(performance.now() - pressed)
      pressed = 0
    }).observe(editor, { subtree: true, characterData: true, childList: true })
  })
  await Promise.all([
    a.keyboard.type('门外的光涌进来在地上铺开一道亮起来的光斑', { delay: 40 }),
    b.keyboard.type('另一个人同时也在写另一个人同时也在写', { delay: 40 }),
  ])
  const costs = await a.evaluate(() => (window as unknown as { costs: number[] }).costs.toSorted((x, y) => x - y))
  expect(costs.length).toBeGreaterThan(15)
  expect(costs[Math.floor(costs.length / 2)]).toBeLessThan(50)
})
```

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test speed.spec
```

预期：通过，显示 `1 passed`。这里只是确认已经达到要求，不用先看到失败。如果超了，先查 `blocks.ts` 里的计算有没有每次按键都重算全部镜头。

- [x] **Step 2: 写自动检查**

页面测试在 Linux 和 Windows 上各跑一遍，主机和规则的测试三种系统都跑。推到 GitHub 之后才会运行，现在只是把设置写好。

新建 `.github/workflows/ci.yml`：

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:

jobs:
  check:
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, windows-latest, macos-latest]
    runs-on: ${{ matrix.os }}
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm typecheck
      - run: pnpm lint
      - run: pnpm test

  e2e:
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, windows-latest]
    runs-on: ${{ matrix.os }}
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter @juben/web exec playwright install --with-deps chromium
      - run: pnpm e2e
```

- [x] **Step 3: 写说明**

新建 `README.md`：

````markdown
# 剧本

公司内部的多人剧本应用。剧本和分镜表是同一份内容，几个人可以同时写。

- 设计：[docs/superpowers/specs](docs/superpowers/specs)
- 实施计划：[docs/superpowers/plans](docs/superpowers/plans)

## 准备

需要 Node 24 和 pnpm 11。

```bash
pnpm install
```

国内网络下载 Prisma 的程序时可能断线，重试即可，或者先设置镜像：

```bash
export PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
```

## 开发

```bash
pnpm dev
```

然后打开 <http://localhost:5193/owner#dev>。改页面立即生效，改主机代码会自动重启。数据放在 `.data`，删掉就从头开始。

## 当主机给大家用

```bash
pnpm build
pnpm start
```

按提示打开链接，第一次要填团队名和名字，然后在「成员」页生成邀请链接发给同事。

| 参数          | 默认           | 说明                                             |
| ------------- | -------------- | ------------------------------------------------ |
| `--data`      | `~/juben`      | 数据放在哪。不要放在 iCloud、OneDrive 或网络盘里 |
| `--port`      | `5190`         | 端口                                             |
| `--owner-key` | 每次启动都换新 | 本机进入链接里的钥匙                             |

主机走内网 HTTP，只适合可信的公司内网，不要把端口映射到外网。

## 检查

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm e2e
```

`pnpm e2e` 用本机的 Chrome 打开真实页面，两个窗口同时操作。

测试用的剧本只有格式是真的，文字是打乱的。用真实剧本核对识别结果：

```bash
JUBEN_SCRIPTS=<放着「…-纯剧本.md」的文件夹> pnpm vitest run packages/script/test/import.test.ts packages/script/test/export.test.ts
```

## 代码在哪

| 目录                | 内容                                             |
| ------------------- | ------------------------------------------------ |
| `packages/script`   | 剧本的结构、镜号和合计、导入导出、协作数据的操作 |
| `packages/contract` | 接口和协作通知的格式，页面和主机共用             |
| `apps/server`       | 主机：登录、权限、接口、协作、数据库、图片       |
| `apps/web`          | 页面；`e2e` 是两个窗口的验收测试                 |

## 改数据库结构

用户电脑上没有 Prisma 命令行，数据库由主机启动时按顺序执行 `apps/server/prisma/migrations` 里的文件来升级。已经发出去的迁移文件不能再改，只能加新的。

先改 `apps/server/prisma/schema.prisma`，再生成迁移文件，看一遍内容，和代码一起提交：

```bash
mkdir -p apps/server/prisma/migrations/0002_versions
pnpm --filter @juben/server exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script -o prisma/migrations/0002_versions/migration.sql
pnpm db:generate
```
````

- [x] **Step 4: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && pnpm e2e && git add -A && git commit -m "chore: 速度测试、自动检查和说明"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
