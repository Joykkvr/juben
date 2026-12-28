# Task 6: 数据库

> 第 6 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 6 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 主机第一次启动自己建库，以后启动自己升级；升级失败整体撤回；同一份数据不会被两个主机同时写。

**怎么验证：** `pnpm test`，新增 6 条。

**Files:**

- Create: `apps/server/package.json` — 主机的依赖
- Create: `apps/server/tsconfig.json` — 这个包的 TypeScript 设置
- Create: `apps/server/prisma.config.ts` — Prisma 命令行的设置
- Create: `apps/server/prisma/schema.prisma` — 数据表
- Create: `apps/server/prisma/migrations/0001_init/migration.sql` — 第一次建表
- Create: `apps/server/prisma/migrations/migration_lock.toml` — Prisma 要求的标记文件
- Create: `apps/server/src/db/migrate.ts` — 主机启动时自己升级数据库
- Create: `apps/server/src/db/open.ts` — 占住数据文件夹、升级、打开数据库
- Modify: `package.json:10,14`
- Test: `apps/server/test/temporary.ts` — 临时文件夹，测试结束自动清理
- Test: `apps/server/test/db.test.ts` — 建库、升级、撤回、占用

**Interfaces:**

- Consumes: 无

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/server/src/db/open.ts
type Db = PrismaClient
function openDatabase(directory: string, migrations = MIGRATIONS): Promise<{ db: Db; close(): Promise<void> }>

// apps/server/test/temporary.ts
const later: (cleanup: () => Promise<unknown> | void) => undefined
function temporaryDirectory(): string
```

---

- [x] **Step 1: 建主机包和数据表**

`script_docs` 里的完整数据是准的，`scripts` 里的格数、镜数、总时长只是给列表用的副本。装依赖时会下载 Prisma 的程序，国内网络可能断线，重试即可；也可以先运行 `export PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma`。

新建 `apps/server/package.json`：

```json
{
  "name": "@juben/server",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "dependencies": {
    "@hocuspocus/server": "4.11.0",
    "@hono/node-server": "2.2.0",
    "@juben/contract": "workspace:*",
    "@juben/script": "workspace:*",
    "@prisma/adapter-better-sqlite3": "7.10.1",
    "@prisma/client": "7.10.1",
    "better-sqlite3": "13.2.0",
    "exceljs": "4.4.0",
    "hono": "5.0.6",
    "ws": "8.23.4",
    "y-protocols": "1.0.7",
    "yjs": "13.6.33",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "@hocuspocus/provider": "4.11.0",
    "@types/better-sqlite3": "9.6.0",
    "@types/ws": "8.18.2",
    "prisma": "7.10.1"
  }
}
```

新建 `apps/server/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "types": ["node"] },
  "include": ["src", "test", "prisma.config.ts"]
}
```

新建 `apps/server/prisma.config.ts`：

```ts
import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // 只有生成迁移文件时用得到，不会真的写这个文件。
  // 不填的话 prisma migrate diff 会失败，却仍然返回成功，输出是空的。
  datasource: { url: 'file:./unused.db' },
})
```

新建 `apps/server/prisma/schema.prisma`：

```prisma
generator client {
  provider            = "prisma-client"
  output              = "../src/db/generated"
  runtime             = "nodejs"
  moduleFormat        = "esm"
  importFileExtension = "ts"
}

datasource db {
  provider = "sqlite"
}

enum Role {
  admin
  editor
  viewer
}

/// 待批准、已批准在第二份计划里启用，这里先把取值定下来。
enum ScriptStatus {
  draft
  review
  approved
}

model Setting {
  key   String @id
  value String

  @@map("settings")
}

model User {
  id         String    @id
  name       String
  role       Role
  color      String
  createdAt  DateTime  @map("created_at")
  disabledAt DateTime? @map("disabled_at")

  invites         Invite[]
  devices         Device[]
  createdProjects Project[]
  createdScripts  Script[]  @relation("creator")
  editedScripts   Script[]  @relation("editor")
  assets          Asset[]

  @@map("users")
}

model Invite {
  id        String    @id
  codeHash  String    @unique @map("code_hash")
  userId    String    @map("user_id")
  createdAt DateTime  @map("created_at")
  expiresAt DateTime  @map("expires_at")
  usedAt    DateTime? @map("used_at")

  user User @relation(fields: [userId], references: [id])

  @@index([userId])
  @@map("invites")
}

model Device {
  id         String    @id
  keyHash    String    @unique @map("key_hash")
  userId     String    @map("user_id")
  name       String
  createdAt  DateTime  @map("created_at")
  lastSeenAt DateTime  @map("last_seen_at")
  revokedAt  DateTime? @map("revoked_at")

  user User @relation(fields: [userId], references: [id])

  @@index([userId])
  @@map("devices")
}

model Project {
  id          String    @id
  name        String
  createdById String    @map("created_by_id")
  createdAt   DateTime  @map("created_at")
  deletedAt   DateTime? @map("deleted_at")

  createdBy User     @relation(fields: [createdById], references: [id])
  scripts   Script[]

  @@map("projects")
}

model Script {
  id            String       @id
  projectId     String       @map("project_id")
  title         String
  status        ScriptStatus @default(draft)
  defaultTarget Float        @map("default_target")
  createdById   String       @map("created_by_id")
  createdAt     DateTime     @map("created_at")
  updatedById   String       @map("updated_by_id")
  updatedAt     DateTime     @map("updated_at")
  deletedAt     DateTime?    @map("deleted_at")

  /// 下面三项是保存时顺手算的副本，只给列表用，以 script_docs 为准。
  segmentCount Int @map("segment_count")
  shotCount    Int @map("shot_count")
  totalTenths  Int @map("total_tenths")

  project   Project    @relation(fields: [projectId], references: [id], onDelete: Cascade)
  createdBy User       @relation("creator", fields: [createdById], references: [id])
  updatedBy User       @relation("editor", fields: [updatedById], references: [id])
  content   ScriptDoc?

  @@index([projectId])
  @@map("scripts")
}

model ScriptDoc {
  scriptId String   @id @map("script_id")
  state    Bytes
  format   Int
  savedAt  DateTime @map("saved_at")

  script Script @relation(fields: [scriptId], references: [id], onDelete: Cascade)

  @@map("script_docs")
}

/// 编号就是图片内容的 SHA-256，同一张图只存一份。
model Asset {
  id           String   @id
  mime         String
  width        Int
  height       Int
  size         Int
  uploadedById String   @map("uploaded_by_id")
  createdAt    DateTime @map("created_at")

  uploadedBy User @relation(fields: [uploadedById], references: [id])

  @@map("assets")
}
```

修改 `package.json`：

```diff
--- a/package.json
+++ b/package.json
@@ -8,11 +8,12 @@
     "node": ">=24.0.0"
   },
   "scripts": {
+    "db:generate": "pnpm --filter @juben/server exec prisma generate",
     "typecheck": "pnpm -r --parallel exec tsc -p .",
     "lint": "eslint . && prettier --check .",
     "format": "eslint --fix . && prettier --write .",
     "test": "vitest run",
-    "prepare": "husky"
+    "prepare": "husky && pnpm db:generate"
   },
   "devDependencies": {
     "@eslint/js": "10.0.1",
```

运行：

```bash
pnpm install
```

预期：输出里有 `Generated Prisma Client`，最后一行以 `Done in` 开头。

- [x] **Step 2: 加第一个迁移文件**

用户电脑上没有 Prisma 命令行，所以主机自己按顺序执行这些 SQL。下面的内容由 `prisma migrate diff` 从数据表生成，写好后核对两边一致。

新建 `apps/server/prisma/migrations/0001_init/migration.sql`：

```sql
-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL,
    "disabled_at" DATETIME
);

-- CreateTable
CREATE TABLE "invites" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code_hash" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "used_at" DATETIME,
    CONSTRAINT "invites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "devices" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key_hash" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL,
    "last_seen_at" DATETIME NOT NULL,
    "revoked_at" DATETIME,
    CONSTRAINT "devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "projects" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL,
    "deleted_at" DATETIME,
    CONSTRAINT "projects_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "scripts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "default_target" REAL NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL,
    "updated_by_id" TEXT NOT NULL,
    "updated_at" DATETIME NOT NULL,
    "deleted_at" DATETIME,
    "segment_count" INTEGER NOT NULL,
    "shot_count" INTEGER NOT NULL,
    "total_tenths" INTEGER NOT NULL,
    CONSTRAINT "scripts_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "scripts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "scripts_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "script_docs" (
    "script_id" TEXT NOT NULL PRIMARY KEY,
    "state" BLOB NOT NULL,
    "format" INTEGER NOT NULL,
    "saved_at" DATETIME NOT NULL,
    CONSTRAINT "script_docs_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "scripts" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "assets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mime" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "size" INTEGER NOT NULL,
    "uploaded_by_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL,
    CONSTRAINT "assets_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "invites_code_hash_key" ON "invites"("code_hash");

-- CreateIndex
CREATE INDEX "invites_user_id_idx" ON "invites"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "devices_key_hash_key" ON "devices"("key_hash");

-- CreateIndex
CREATE INDEX "devices_user_id_idx" ON "devices"("user_id");

-- CreateIndex
CREATE INDEX "scripts_project_id_idx" ON "scripts"("project_id");
```

新建 `apps/server/prisma/migrations/migration_lock.toml`：

```toml
provider = "sqlite"
```

运行：

```bash
pnpm --filter @juben/server exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --exit-code
```

预期：`No difference detected`。

- [x] **Step 3: 写测试**

新建 `apps/server/test/temporary.ts`：

```ts
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'

const cleanups: (() => Promise<unknown> | void)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** 这条测试结束后执行，后登记的先执行。 */
export const later = (cleanup: () => Promise<unknown> | void) => void cleanups.push(cleanup)

export function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'juben-'))
  // Windows 上程序刚退出时文件可能还占着，多试几次。
  later(() => rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  return directory
}
```

新建 `apps/server/test/db.test.ts`：

```ts
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { expect, it } from 'vitest'
import { migrate } from '../src/db/migrate.ts'
import { openDatabase } from '../src/db/open.ts'
import { temporaryDirectory } from './temporary.ts'

const MIGRATIONS = fileURLToPath(new URL('../prisma/migrations', import.meta.url))

/** 复制一份真实的迁移，再加一个新的，模拟应用升级。 */
function withExtraMigration(sql: string): string {
  const directory = join(temporaryDirectory(), 'migrations')
  cpSync(MIGRATIONS, directory, { recursive: true })
  mkdirSync(join(directory, '9999_extra'))
  writeFileSync(join(directory, '9999_extra', 'migration.sql'), sql)
  return directory
}

const tables = (file: string) => {
  const db = new Database(file, { readonly: true })
  const names = db.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all()
  db.close()
  return names
}

it('第一次打开建好全部表，再打开不重复执行', () => {
  const file = join(temporaryDirectory(), 'juben.db')
  expect(migrate(file, MIGRATIONS)).toEqual(['0001_init'])
  expect(tables(file)).toEqual(
    expect.arrayContaining(['users', 'devices', 'invites', 'projects', 'scripts', 'script_docs', 'assets', 'settings']),
  )
  expect(migrate(file, MIGRATIONS)).toEqual([])
})

it('升级只执行新增的迁移', () => {
  const file = join(temporaryDirectory(), 'juben.db')
  migrate(file, MIGRATIONS)
  expect(migrate(file, withExtraMigration('CREATE TABLE extra (id TEXT);'))).toEqual(['9999_extra'])
  expect(tables(file)).toContain('extra')
})

it('升级中途失败就整体撤回', () => {
  const file = join(temporaryDirectory(), 'juben.db')
  migrate(file, MIGRATIONS)
  const broken = withExtraMigration('CREATE TABLE extra (id TEXT); 这不是 SQL;')
  expect(() => migrate(file, broken)).toThrow()
  expect(tables(file)).not.toContain('extra')
  expect(migrate(file, MIGRATIONS)).toEqual([])
})

it('数据比应用新时拒绝打开', () => {
  const file = join(temporaryDirectory(), 'juben.db')
  migrate(file, withExtraMigration('CREATE TABLE extra (id TEXT);'))
  expect(() => migrate(file, MIGRATIONS)).toThrow('请安装新版应用')
})

it('同一份数据不能被两个主机同时使用，关掉之后可以再打开', async () => {
  const directory = temporaryDirectory()
  const first = await openDatabase(directory)
  await expect(openDatabase(directory)).rejects.toThrow('正在被另一个主机程序使用')
  await first.close()
  await (await openDatabase(directory)).close()
})

it('写入等硬盘确认，外键有效', async () => {
  const { db, close } = await openDatabase(temporaryDirectory())
  const read = async (name: string) => Object.values((await db.$queryRawUnsafe<object[]>(`PRAGMA ${name}`))[0]!)[0]
  expect([await read('journal_mode'), Number(await read('synchronous')), Number(await read('foreign_keys'))]).toEqual([
    'wal',
    2,
    1,
  ])
  await close()
})
```

- [x] **Step 4: 运行，确认失败**

运行：

```bash
pnpm vitest run apps/server/test/db.test.ts
```

预期：失败，提示 `Cannot find module '../src/db/migrate.ts'`。

- [x] **Step 5: 写升级**

所有待执行的迁移放在同一个事务里，任何一步失败就整体撤回。数据比应用新时拒绝打开，避免旧版应用弄坏它。

新建 `apps/server/src/db/migrate.ts`：

```ts
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'

/** 数据库是用更新的版本写的，旧版应用打开会弄坏它。 */
export class DatabaseTooNewError extends Error {
  constructor(unknownMigrations: string[]) {
    super(`这份数据是用更新的版本创建的，请安装新版应用（多出的迁移：${unknownMigrations.join('、')}）`)
  }
}

/**
 * 按名字顺序执行还没执行过的迁移文件。用户电脑上没有 Prisma 命令行，所以由主机自己执行。
 * 所有待执行的迁移放在同一个事务里：任何一步失败就整体撤回，数据库保持原样。
 */
export function migrate(file: string, directory: string): string[] {
  const available = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(directory, entry.name, 'migration.sql')))
    .map((entry) => entry.name)
    .sort()
  const db = new Database(file)
  try {
    db.pragma('journal_mode = WAL')
    db.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)')
    const applied = db.prepare<[], string>('SELECT name FROM _migrations').pluck().all()
    const unknown = applied.filter((name) => !available.includes(name))
    if (unknown.length > 0) throw new DatabaseTooNewError(unknown)

    const pending = available.filter((name) => !applied.includes(name))
    // SQLite 改表结构要重建整张表，期间外键会暂时对不上，所以先关掉，提交前再统一检查。
    db.pragma('foreign_keys = OFF')
    db.transaction(() => {
      for (const name of pending) {
        db.exec(readFileSync(join(directory, name, 'migration.sql'), 'utf8'))
        db.prepare('INSERT INTO _migrations VALUES (?, ?)').run(name, new Date().toISOString())
      }
      const broken = db.pragma('foreign_key_check') as unknown[]
      if (broken.length > 0) throw new Error(`升级后有 ${broken.length} 处数据对不上，已撤回`)
    })()
    return pending
  } finally {
    db.close()
  }
}
```

- [x] **Step 6: 写打开数据库**

两处要注意：用 SQLite 的文件锁占住数据文件夹，程序异常退出时系统会自动放开；`synchronous` 要改成 `FULL`，默认设置下断电可能丢掉刚保存的内容，而「已保存」必须是真的写进了硬盘。

新建 `apps/server/src/db/open.ts`：

```ts
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import Database from 'better-sqlite3'
import { PrismaClient } from './generated/client.ts'
import { migrate } from './migrate.ts'

export type Db = PrismaClient

const MIGRATIONS = fileURLToPath(new URL('../../prisma/migrations', import.meta.url))

export class DataInUseError extends Error {
  constructor(directory: string) {
    super(`这份数据正在被另一个主机程序使用：${directory}`)
  }
}

/**
 * 占住数据文件夹，避免两个主机程序同时写同一份数据。
 * 用 SQLite 的文件锁：程序异常退出时由系统自动释放，不会留下失效的锁文件。
 */
function lock(directory: string): Database.Database {
  const db = new Database(join(directory, 'juben.lock'), { timeout: 0 })
  try {
    db.exec('BEGIN EXCLUSIVE')
    return db
  } catch {
    db.close()
    throw new DataInUseError(directory)
  }
}

export async function openDatabase(directory: string, migrations = MIGRATIONS) {
  mkdirSync(directory, { recursive: true })
  const held = lock(directory)
  try {
    const file = join(directory, 'juben.db')
    migrate(file, migrations)
    const db: Db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: `file:${file}` }) })
    await db.$connect()
    // WAL 模式下这个组件默认不等硬盘确认，断电可能丢掉刚保存的内容。「已保存」必须是真的写进硬盘。
    await db.$executeRawUnsafe('PRAGMA synchronous = FULL')
    return {
      db,
      async close() {
        await db.$disconnect()
        held.close()
      },
    }
  } catch (error) {
    held.close()
    throw error
  }
}
```

- [x] **Step 7: 运行，确认通过**

运行：

```bash
pnpm vitest run apps/server/test/db.test.ts
```

预期：通过，显示 `Tests 6 passed (6)`。

- [x] **Step 8: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(server): 数据库和自动升级"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
