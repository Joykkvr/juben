# Task 1: 工作区、剧本结构、镜号和合计

> 第 1 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 1 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 项目能装依赖、跑测试。给一份剧本，能算出每格的镜号、合计和目标、几镜没填时长，能从文字里认出景别。

**怎么验证：** `pnpm test`，13 条。

**Files:**

- Create: `.gitignore` — 不进仓库的文件
- Create: `package.json` — 命令，以及开发工具的版本
- Create: `pnpm-workspace.yaml` — 工作区，指定 better-sqlite3 的版本，允许谁运行安装脚本
- Create: `tsconfig.base.json` — 各包共用的 TypeScript 设置
- Create: `vitest.config.ts` — 自动测试的范围和时限
- Create: `eslint.config.js` — 代码检查规则
- Create: `.prettierrc.json` — 排版规则
- Create: `.prettierignore` — 不排版的文件
- Create: `.husky/pre-commit` — 提交前自动检查，不过不许提交
- Create: `packages/script/package.json` — 规则包的依赖
- Create: `packages/script/tsconfig.json` — 这个包的 TypeScript 设置
- Create: `packages/script/src/ids.ts` — 生成永久编号
- Create: `packages/script/src/kinds.ts` — 镜里文字的类型、景别，从文字里认景别
- Create: `packages/script/src/seconds.ts` — 时长的读写和相加
- Create: `packages/script/src/nodes.ts` — 剧本的文档结构，编辑器和主机共用
- Create: `packages/script/src/outline.ts` — 从文档算出格、镜号、合计
- Create: `packages/script/src/index.ts` — 规则包的入口
- Create: `TECH_STACK.md` — 公司技术栈规范，原样复制
- Test: `packages/script/test/build.ts` — 测试里拼文档的小工具
- Test: `packages/script/test/outline.test.ts` — 时长、景别、镜号、合计

**Interfaces:**

- Consumes: 无

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// packages/script/src/ids.ts
function newId(): string

// packages/script/src/kinds.ts
const FIELD_KINDS: readonly ['visual', 'camera', 'sound', 'dialogue', 'note']
type FieldKind = (typeof FIELD_KINDS)[number]
const KIND_LABELS: Record<FieldKind, string>
const DEFAULT_KINDS: readonly FieldKind[]
function toKind(value: unknown): FieldKind
const SHOT_SIZES: readonly ['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写']
type ShotSize = (typeof SHOT_SIZES)[number]
function toSize(value: unknown): ShotSize | null
function detectSize(visual: string, camera: string): ShotSize | null

// packages/script/src/nodes.ts
const Segment: Node<any, any>
const Shot: Node<any, any>
function createExtensions(overrides: NodeOverrides = {}): Extensions
const scriptSchema: Schema
interface NodeOverrides {
  segment?: Node
  shot?: Node
  field?: Node
  shotImage?: Node
}

// packages/script/src/outline.ts
interface OutlineShot extends ShotContent {
  /** 镜号，每格从 1 开始，由位置算出来，不存进文档。 */
  no: number
  /** 在编辑器文档里的位置。 */
  pos: number
  segmentIndex: number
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
interface Outline {
  segments: OutlineSegment[]
  /** 格数，不含「未分格」。 */
  segmentCount: number
  shotCount: number
  totalTenths: number
}
function readShot(node: PMNode): ShotContent
function buildOutline(doc: PMNode, defaultTarget: number): Outline
interface ShotContent {
  id: string
  seconds: number | null
  size: ShotSize | null
  /** 每类文字按出现顺序排列，空段落不算。 */
  texts: Record<FieldKind, string[]>
  images: string[]
}
type SegmentStatus = 'empty' | 'ok' | 'mismatch' | 'missing'

// packages/script/src/seconds.ts
const DEFAULT_TARGET_SECONDS = 15
function toTenths(seconds: number): number
function parseSeconds(input: string): number | null
function formatSeconds(seconds: number): string
function formatTotal(tenths: number): string

// packages/script/test/build.ts
const text: (value: string, ...marks: string[]) => JSONContent
const p: (value: string | JSONContent[], id: string | null = null) => JSONContent
const h: (level: number, value: string, id: string | null = null) => JSONContent
const segment: (title: string, id: string | null = null, targetSeconds: number | null = null) => JSONContent
const field: (kind: string, value: string | JSONContent[]) => JSONContent
const image: (assetId: string) => JSONContent
const shot: (
  attrs: { id?: string | null; seconds?: number | null; size?: string | null },
  ...content: JSONContent[]
) => JSONContent
const docJSON: (...content: JSONContent[]) => JSONContent
```

---

- [ ] **Step 1: 建仓库，先提交设计文档和这份计划**

`剧本` 文件夹现在还不是 git 仓库。先把文档提交到 `main`，再开一个分支写代码，以后评审时能看出改了什么。

新建 `.gitignore`：

```text
node_modules
dist
generated
test-results
.data
.env
.DS_Store
```

运行：

```bash
git init -b main
git add .gitignore docs
git commit -m "docs: 第一期设计和第一份实施计划"
git switch -c write-together
```

预期：最后一行是 `Switched to a new branch 'write-together'`。

- [ ] **Step 2: 建工作区，装依赖**

依赖的版本全部写死，不带 `^`，换电脑装出来也一样。三处容易踩坑的设置：

- `tsconfig.base.json` 里的 `erasableSyntaxOnly`：Node 24 直接运行 `.ts` 文件，不经过编译，所以不能写 `enum`、构造函数参数属性这类要编译的写法，引用文件时要带 `.ts` 后缀。
- `pnpm-workspace.yaml` 里的 `overrides`：better-sqlite3 13 版自带编译好的文件，12 版要在每台电脑上编译。
- `.prettierignore` 里有 `TECH_STACK.md`：它是公司规范的副本，要和原件一字不差。

新建 `package.json`：

```json
{
  "name": "juben",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@11.1.2",
  "engines": {
    "node": ">=24.0.0"
  },
  "scripts": {
    "typecheck": "pnpm -r --parallel exec tsc -p .",
    "lint": "eslint . && prettier --check .",
    "format": "eslint --fix . && prettier --write .",
    "test": "vitest run",
    "prepare": "husky"
  },
  "devDependencies": {
    "@eslint/js": "10.0.1",
    "@types/node": "24.19.5",
    "eslint": "10.17.0",
    "eslint-plugin-react-hooks": "7.1.1",
    "husky": "9.1.7",
    "lint-staged": "17.7.1",
    "prettier": "3.10.3",
    "typescript": "6.0.3",
    "typescript-eslint": "8.77.0",
    "vite": "8.4.6",
    "vitest": "5.1.2"
  },
  "lint-staged": {
    "*.{ts,tsx,js}": [
      "eslint --fix --max-warnings 0",
      "prettier --write"
    ],
    "*.{json,css,html,md,yaml,yml}": "prettier --write"
  }
}
```

新建 `pnpm-workspace.yaml`：

```yaml
packages:
  - packages/*
  - apps/*

overrides:
  # Prisma 的 SQLite 适配器声明用 12 版，但 13 版才自带编译好的文件，不用在每台电脑上编译。
  better-sqlite3: 13.2.0

allowBuilds:
  # 下载生成迁移文件用的程序。
  '@prisma/engines': true
  prisma: false
  better-sqlite3: false
```

新建 `tsconfig.base.json`：

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "verbatimModuleSyntax": true,
    "erasableSyntaxOnly": true,
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "types": []
  }
}
```

新建 `vitest.config.ts`：

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    // 要启动真实主机，还要等它存盘。电脑忙的时候默认的 5 秒不够。
    testTimeout: 20_000,
  },
})
```

新建 `eslint.config.js`：

```js
import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig(
  globalIgnores(['**/dist', '**/generated', '**/test-results', '.data', 'docs']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['vitest.config.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // 网页事件可以直接用 async 函数，出错由 useAction 统一提示。
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
      // Yjs 的节点有自己的 toString。
      '@typescript-eslint/no-base-to-string': ['error', { ignoredTypeNames: ['YXmlFragment', 'YXmlElement'] }],
    },
  },
  { files: ['apps/web/src/**'], extends: [reactHooks.configs.flat['recommended-latest']] },
  {
    // 测试里直接读 JSON 和数据库的原始结果，类型是 any 没有关系。
    files: ['**/test/**', '**/e2e/**'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
)
```

新建 `.prettierrc.json`：

```json
{ "semi": false, "singleQuote": true, "printWidth": 120 }
```

新建 `.prettierignore`：

```text
pnpm-lock.yaml
TECH_STACK.md
**/dist
**/generated
**/test-results
**/test/fixtures
docs
.data
```

新建 `.husky/pre-commit`：

```sh
pnpm exec lint-staged
pnpm typecheck
```

新建 `packages/script/package.json`：

```json
{
  "name": "@juben/script",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "dependencies": {
    "@tiptap/core": "3.35.3",
    "@tiptap/extension-table": "3.35.3",
    "@tiptap/pm": "3.35.3",
    "@tiptap/starter-kit": "3.35.3",
    "@tiptap/y-tiptap": "3.3.3",
    "marked": "17.0.6",
    "y-protocols": "1.0.7",
    "yjs": "13.6.33"
  }
}
```

新建 `packages/script/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "types": ["node"] },
  "include": ["src", "test"]
}
```

运行：

```bash
cp ../技术栈/TECH_STACK.md .
pnpm install
```

预期：最后一行以 `Done in` 开头。

- [ ] **Step 3: 写测试**

`build.ts` 是拼文档用的小工具，后面的任务也用它。

新建 `packages/script/test/build.ts`：

```ts
import type { JSONContent } from '@tiptap/core'
import { scriptSchema } from '../src/index.ts'

/** 测试里拼文档用的小工具。 */
export const text = (value: string, ...marks: string[]): JSONContent =>
  marks.length > 0
    ? { type: 'text', text: value, marks: marks.map((type) => ({ type })) }
    : { type: 'text', text: value }

const inline = (value: string | JSONContent[]): JSONContent[] =>
  typeof value === 'string' ? (value ? [text(value)] : []) : value

export const p = (value: string | JSONContent[], id: string | null = null): JSONContent => ({
  type: 'paragraph',
  attrs: { id },
  content: inline(value),
})

export const h = (level: number, value: string, id: string | null = null): JSONContent => ({
  type: 'heading',
  attrs: { level, id },
  content: inline(value),
})

export const segment = (title: string, id: string | null = null, targetSeconds: number | null = null): JSONContent => ({
  type: 'segment',
  attrs: { id, targetSeconds },
  content: inline(title),
})

export const field = (kind: string, value: string | JSONContent[]): JSONContent => ({
  type: 'field',
  attrs: { kind },
  content: inline(value),
})

export const image = (assetId: string): JSONContent => ({ type: 'shotImage', attrs: { assetId } })

export const shot = (
  attrs: { id?: string | null; seconds?: number | null; size?: string | null },
  ...content: JSONContent[]
): JSONContent => ({
  type: 'shot',
  attrs: { id: null, seconds: null, size: null, ...attrs },
  content,
})

export const docJSON = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })

export const doc = (...content: JSONContent[]) => {
  const node = scriptSchema.nodeFromJSON(docJSON(...content))
  node.check()
  return node
}
```

新建 `packages/script/test/outline.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { buildOutline, detectSize, formatSeconds, formatTotal, newId, parseSeconds } from '../src/index.ts'
import { doc, field, image, p, segment, shot } from './build.ts'

describe('时长', () => {
  it('认得几种写法，保留一位小数', () => {
    expect(['3', '3.5', '3.5s', ' 3.5 秒 ', '2.25', '1.04'].map(parseSeconds)).toEqual([3, 3.5, 3.5, 3.5, 2.3, 1])
  })

  it('空白、0、负数、文字和离谱的数都不算', () => {
    expect(['', '0', '-1', '三秒', '3.5.1', '601', '0.04'].map(parseSeconds)).toEqual(Array(7).fill(null))
  })

  it('显示时去掉多余的 0，合计固定一位小数', () => {
    expect([formatSeconds(3), formatSeconds(3.5), formatTotal(150)]).toEqual(['3', '3.5', '15.0'])
  })
})

describe('景别识别', () => {
  it('先看画面第一句', () => {
    expect(detectSize('中近景。后面提到特写也不管。', '全景')).toBe('中近景')
  })

  it('画面第一句没有，再看镜头', () => {
    expect(detectSize('切到侧面。中景。', '特写，机位固定')).toBe('特写')
  })

  it('找不到或不唯一就留空', () => {
    expect(detectSize('它站着。', '机位固定')).toBeNull()
    expect(detectSize('从中景推到近景。', '特写')).toBeNull()
  })

  it('「大特写」不会认成「特写」，同一个词出现两次算一个', () => {
    expect(detectSize('大特写。', '')).toBe('大特写')
    expect(detectSize('中景，还是中景。', '')).toBe('中景')
  })
})

describe('统计', () => {
  const sample = doc(
    p('规格'),
    segment('A · 出门', 'a'),
    shot({ id: 's1', seconds: 7.7 }, field('visual', '甲'), field('camera', '低角度')),
    p('夹在中间的说明'),
    shot({ id: 's2', seconds: 7.3 }, field('visual', '乙'), field('visual', '丙'), image('img1')),
    segment('B · 归家', 'b', 12),
    shot({ id: 's3', seconds: 10 }),
    shot({ id: 's4' }),
  )

  it('每格的镜号从 1 开始，说明文字不影响编号', () => {
    const outline = buildOutline(sample, 15)
    expect(outline.segments.map((s) => s.shots.map((x) => [x.id, x.no]))).toEqual([
      [
        ['s1', 1],
        ['s2', 2],
      ],
      [
        ['s3', 1],
        ['s4', 2],
      ],
    ])
  })

  it('合计没有小数误差；没填时长的格单独标出来', () => {
    const [a, b] = buildOutline(sample, 15).segments
    expect([a!.totalTenths, a!.targetTenths, a!.status]).toEqual([150, 150, 'ok'])
    expect([b!.totalTenths, b!.targetTenths, b!.status, b!.missing]).toEqual([100, 120, 'missing', 1])
  })

  it('同类文字可以有多段，参考图按顺序列出', () => {
    const second = buildOutline(sample, 15).segments[0]!.shots[1]!
    expect(second.texts.visual).toEqual(['乙', '丙'])
    expect(second.images).toEqual(['img1'])
  })

  it('第一个格之前的镜归到「未分格」，但不算格数', () => {
    const outline = buildOutline(doc(shot({ id: 'x', seconds: 3 }), segment('A', 'a')), 15)
    expect(outline.segments.map((s) => [s.id, s.title, s.shots.length])).toEqual([
      [null, '未分格', 1],
      ['a', 'A', 0],
    ])
    expect([outline.segmentCount, outline.shotCount, outline.totalTenths]).toEqual([1, 1, 30])
  })

  it('不认识的类型按备注算，不丢文字', () => {
    const outline = buildOutline(doc(shot({ id: 'x' }, field('将来的类型', '内容'))), 15)
    expect(outline.segments[0]!.shots[0]!.texts.note).toEqual(['内容'])
  })
})

it('编号不重复，只含小写字母和数字', () => {
  const ids = new Set(Array.from({ length: 2000 }, newId))
  expect(ids.size).toBe(2000)
  expect([...ids].every((id) => /^[0-9a-z]{16}$/.test(id))).toBe(true)
})
```

- [ ] **Step 4: 运行，确认失败**

运行：

```bash
pnpm vitest run packages/script/test/outline.test.ts
```

预期：失败，提示 `Cannot find module '../src/index.ts'`。

- [ ] **Step 5: 写编号、类型和时长**

时长一律先换成「十分之一秒」的整数再相加，避免 0.1 + 0.2 这类误差。编号不用 `crypto.randomUUID`，因为页面从内网 HTTP 打开时，浏览器会禁用它。

新建 `packages/script/src/ids.ts`：

```ts
/** 32 个字符，去掉了容易看混的 i l o u。256 能被 32 整除，取余不会偏向某些字符。 */
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'

/**
 * 生成内容块的永久编号，80 位随机数。
 * 不用 crypto.randomUUID：页面从内网 HTTP 打开时，浏览器会禁用它。
 */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let id = ''
  for (const byte of bytes) id += ALPHABET[byte % 32]
  return id
}
```

新建 `packages/script/src/kinds.ts`：

```ts
/** 镜里一段文字的类型，顺序就是分镜表的列顺序。 */
export const FIELD_KINDS = ['visual', 'camera', 'sound', 'dialogue', 'note'] as const
export type FieldKind = (typeof FIELD_KINDS)[number]

export const KIND_LABELS: Record<FieldKind, string> = {
  visual: '画面',
  camera: '镜头',
  sound: '音效',
  dialogue: '对白',
  note: '备注',
}

/** 新建一镜时默认带的几段空文字。 */
export const DEFAULT_KINDS: readonly FieldKind[] = ['visual', 'camera', 'sound']

/** 不认识的类型按备注显示，这样旧页面遇到新类型也不会丢内容。 */
export function toKind(value: unknown): FieldKind {
  return FIELD_KINDS.includes(value as FieldKind) ? (value as FieldKind) : 'note'
}

/** 从远到近排列，也是下拉框里的顺序。 */
export const SHOT_SIZES = ['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写'] as const
export type ShotSize = (typeof SHOT_SIZES)[number]

export function toSize(value: unknown): ShotSize | null {
  return SHOT_SIZES.includes(value as ShotSize) ? (value as ShotSize) : null
}

// 长词放前面，否则「大特写」会先被「特写」匹配走。
const SIZE_WORDS = /大远景|大特写|中近景|远景|全景|中景|近景|特写/g

function sizesIn(text: string): ShotSize[] {
  return [...new Set(text.match(SIZE_WORDS) ?? [])] as ShotSize[]
}

/**
 * 从文字里认景别：先看画面第一句，没有再看「镜头」那一行。
 * 找不到或不唯一就返回 null，留给人来选。
 */
export function detectSize(visual: string, camera: string): ShotSize | null {
  const firstSentence = visual.split(/[。！？!?\n]/, 1)[0] ?? ''
  const inVisual = sizesIn(firstSentence)
  const found = inVisual.length > 0 ? inVisual : sizesIn(camera)
  return found.length === 1 ? found[0]! : null
}
```

新建 `packages/script/src/seconds.ts`：

```ts
export const DEFAULT_TARGET_SECONDS = 15
export const MAX_SECONDS = 600

/** 时长保留一位小数。一律先换成「十分之一秒」的整数再相加，避免 0.1 + 0.2 这类误差。 */
export function toTenths(seconds: number): number {
  return Math.round(seconds * 10)
}

/** 「3」「3.5」「3.5s」「3.5 秒」都认；空白、0、负数和超出上限的返回 null。 */
export function parseSeconds(input: string): number | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*$/i.exec(input)
  if (!match) return null
  const tenths = toTenths(Number(match[1]))
  return tenths > 0 && tenths <= MAX_SECONDS * 10 ? tenths / 10 : null
}

/** 写进镜头标记用：3 → 「3」，3.5 → 「3.5」。 */
export function formatSeconds(seconds: number): string {
  return String(toTenths(seconds) / 10)
}

/** 显示合计用，固定一位小数：15 → 「15.0」。 */
export function formatTotal(tenths: number): string {
  return (tenths / 10).toFixed(1)
}
```

- [ ] **Step 6: 写剧本的文档结构**

结构故意放得很宽：镜允许为空、同类文字可以有多段、顺序随意。协作库遇到不合规则的节点会直接删掉它，规则越严越容易丢字。

新建 `packages/script/src/nodes.ts`：

```ts
import { Extension, getSchema, mergeAttributes, Node } from '@tiptap/core'
import type { Extensions } from '@tiptap/core'
import { TableKit } from '@tiptap/extension-table'
import type { Schema } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { toKind, toSize } from './kinds.ts'
import { parseSeconds } from './seconds.ts'

/** 编号不写进网页，所以复制粘贴出来的内容没有编号，会重新生成。 */
const hidden = { default: null, rendered: false }

/** 时长写进 data-*，在编辑器里复制粘贴时能带上。 */
const secondsIn = (name: string, data: string) => ({
  default: null,
  parseHTML: (el: HTMLElement) => parseSeconds(el.dataset[data] ?? ''),
  renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { [`data-${data}`]: attrs[name] } : {}),
})

/** 格：一行标题。targetSeconds 为空表示用整份剧本的默认值。 */
export const Segment = Node.create({
  name: 'segment',
  group: 'block',
  content: 'text*',
  marks: '',
  defining: true,
  addAttributes: () => ({ id: hidden, targetSeconds: secondsIn('targetSeconds', 'target') }),
  parseHTML: () => [{ tag: 'div[data-segment]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-segment': '' }, HTMLAttributes), 0],
})

/**
 * 镜。内容规则故意放得很宽：允许为空、允许同类文字多段、允许任意顺序。
 * 协作库遇到不合规则的节点会直接删掉它，规则越严越容易丢内容。
 */
export const Shot = Node.create({
  name: 'shot',
  group: 'block',
  content: '(field | shotImage)*',
  defining: true,
  isolating: true,
  selectable: false,
  addAttributes: () => ({
    id: hidden,
    seconds: secondsIn('seconds', 'seconds'),
    size: {
      default: null,
      parseHTML: (el: HTMLElement) => toSize(el.dataset.size),
      renderHTML: (attrs: Record<string, unknown>) => (attrs.size ? { 'data-size': attrs.size } : {}),
    },
  }),
  parseHTML: () => [{ tag: 'section[data-shot]' }],
  renderHTML: ({ HTMLAttributes }) => ['section', mergeAttributes({ 'data-shot': '' }, HTMLAttributes), 0],
})

/** 镜里的一段文字。改类型只改 kind，不要换节点，否则别人正在输入的字会丢。 */
export const Field = Node.create({
  name: 'field',
  content: 'text*',
  marks: 'bold italic',
  defining: true,
  addAttributes: () => ({
    kind: {
      default: 'visual',
      parseHTML: (el: HTMLElement) => toKind(el.dataset.kind),
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-kind': attrs.kind }),
    },
  }),
  parseHTML: () => [{ tag: 'p[data-kind]', priority: 60 }],
  renderHTML: ({ HTMLAttributes }) => ['p', HTMLAttributes, 0],
})

/** 参考图，只记图片编号，图片文件由主机保存。 */
export const ShotImage = Node.create({
  name: 'shotImage',
  atom: true,
  selectable: false,
  addAttributes: () => ({
    assetId: {
      default: null,
      parseHTML: (el: HTMLElement) => el.dataset.asset ?? null,
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-asset': attrs.assetId }),
    },
  }),
  parseHTML: () => [{ tag: 'span[data-asset]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes],
})

/** 段落和标题的永久编号，评论靠它定位。分段时新的一段不继承编号。 */
export const BlockId = Extension.create({
  name: 'blockId',
  addGlobalAttributes: () => [
    { types: ['paragraph', 'heading'], attributes: { id: { ...hidden, keepOnSplit: false } } },
  ],
})

export interface NodeOverrides {
  segment?: Node
  shot?: Node
  field?: Node
  shotImage?: Node
}

/** 编辑器和主机共用的扩展。页面通过 overrides 换上带界面的版本，结构不变。 */
export function createExtensions(overrides: NodeOverrides = {}): Extensions {
  return [
    StarterKit.configure({
      // 撤销由协作功能负责；自动补尾段会让每个人各补一段；下划线没有 Markdown 写法。
      undoRedo: false,
      trailingNode: false,
      underline: false,
      heading: { levels: [1, 2, 3, 4] },
      link: { openOnClick: false, autolink: false, linkOnPaste: false },
    }),
    TableKit.configure({ table: { resizable: false } }),
    BlockId,
    overrides.segment ?? Segment,
    overrides.shot ?? Shot,
    overrides.field ?? Field,
    overrides.shotImage ?? ShotImage,
  ]
}

export const scriptSchema: Schema = getSchema(createExtensions())
```

- [ ] **Step 7: 写镜号和合计**

镜号和合计都从文档算出来，不存进文档。页面、导出、列表统计都用 `buildOutline`，不要在别处另算。

新建 `packages/script/src/outline.ts`：

```ts
import type { Node as PMNode } from '@tiptap/pm/model'
import { FIELD_KINDS, toKind, toSize } from './kinds.ts'
import type { FieldKind, ShotSize } from './kinds.ts'
import { toTenths } from './seconds.ts'

export interface ShotContent {
  id: string
  seconds: number | null
  size: ShotSize | null
  /** 每类文字按出现顺序排列，空段落不算。 */
  texts: Record<FieldKind, string[]>
  images: string[]
}

export interface OutlineShot extends ShotContent {
  /** 镜号，每格从 1 开始，由位置算出来，不存进文档。 */
  no: number
  /** 在编辑器文档里的位置。 */
  pos: number
  segmentIndex: number
}

export type SegmentStatus = 'empty' | 'ok' | 'mismatch' | 'missing'

export interface OutlineSegment {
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

export interface Outline {
  segments: OutlineSegment[]
  /** 格数，不含「未分格」。 */
  segmentCount: number
  shotCount: number
  totalTenths: number
}

export const UNGROUPED_TITLE = '未分格'

// 编辑器里没改过的节点是同一个对象，所以打字时只需要重算正在改的那一镜。
const contentCache = new WeakMap<PMNode, ShotContent>()

export function readShot(node: PMNode): ShotContent {
  const cached = contentCache.get(node)
  if (cached) return cached
  const texts = Object.fromEntries(FIELD_KINDS.map((kind) => [kind, []])) as unknown as Record<FieldKind, string[]>
  const images: string[] = []
  node.forEach((child) => {
    if (child.type.name === 'shotImage') {
      const id = String(child.attrs.assetId ?? '')
      // 两个人同时换顺序时，同一张图可能出现两次，只算一次。
      if (id && !images.includes(id)) images.push(id)
    } else if (child.textContent.trim()) {
      texts[toKind(child.attrs.kind)].push(child.textContent)
    }
  })
  const seconds = Number(node.attrs.seconds)
  const content: ShotContent = {
    id: String(node.attrs.id ?? ''),
    seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
    size: toSize(node.attrs.size),
    texts,
    images,
  }
  contentCache.set(node, content)
  return content
}

function statusOf(segment: OutlineSegment): SegmentStatus {
  if (segment.shots.length === 0) return 'empty'
  if (segment.missing > 0) return 'missing'
  return segment.totalTenths === segment.targetTenths ? 'ok' : 'mismatch'
}

/** 从文档算出格、镜号、合计。界面、导出、列表统计都用它，不要在别处另算。 */
export function buildOutline(doc: PMNode, defaultTarget: number): Outline {
  const segments: OutlineSegment[] = []
  const open = (id: string | null, title: string, pos: number, target: number) => {
    const segment: OutlineSegment = {
      id,
      title,
      pos,
      targetTenths: toTenths(target),
      totalTenths: 0,
      missing: 0,
      status: 'empty',
      shots: [],
    }
    segments.push(segment)
    return segment
  }

  doc.forEach((node, pos) => {
    if (node.type.name === 'segment') {
      open(
        String(node.attrs.id ?? ''),
        node.textContent,
        pos,
        (node.attrs.targetSeconds as number | null) ?? defaultTarget,
      )
    } else if (node.type.name === 'shot') {
      const segment = segments.at(-1) ?? open(null, UNGROUPED_TITLE, 0, defaultTarget)
      const content = readShot(node)
      segment.shots.push({
        ...content,
        no: segment.shots.length + 1,
        pos,
        segmentIndex: segments.length - 1,
      })
      if (content.seconds === null) segment.missing += 1
      else segment.totalTenths += toTenths(content.seconds)
    }
  })
  for (const segment of segments) segment.status = statusOf(segment)

  return {
    segments,
    segmentCount: segments.filter((segment) => segment.id !== null).length,
    shotCount: segments.reduce((sum, segment) => sum + segment.shots.length, 0),
    totalTenths: segments.reduce((sum, segment) => sum + segment.totalTenths, 0),
  }
}
```

新建 `packages/script/src/index.ts`：

```ts
export type { JSONContent } from '@tiptap/core'
export * from './ids.ts'
export * from './kinds.ts'
export * from './nodes.ts'
export * from './outline.ts'
export * from './seconds.ts'
```

- [ ] **Step 8: 运行，确认通过**

运行：

```bash
pnpm vitest run packages/script/test/outline.test.ts
```

预期：通过，显示 `Tests 13 passed (13)`。

- [ ] **Step 9: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(script): 剧本结构、镜号、合计和景别识别"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
