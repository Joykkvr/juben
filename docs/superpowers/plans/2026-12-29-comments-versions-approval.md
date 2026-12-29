# 评论、版本、批准 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 剧本写完能走完一轮审稿：挂在镜头上评论、随时找回旧内容、看清两个版本差在哪、管理员批准后锁定。

**Architecture:** 评论、版本、状态记录存在主机的数据库里，走普通接口；有变化时主机通过协作连接通知开着的页面重新取。版本存的是整份内容的 JSON，对比和「把旧内容写回协作数据」都是 `packages/script` 里的纯函数。锁定由主机在内存里判断，不收改动，不靠断开连接。

**Tech Stack:** 沿用第一份计划，只新增 `diff` 10.0.1（BSD-3，文字对比），加在 `packages/script`。

**设计文档：** [2026-12-28-script-app-design.md](../specs/2026-12-28-script-app-design.md) 第 9、10、11.5、11.7 节。这是 16.1 里三份计划的第二份。

## Global Constraints

第一份计划的 [Global Constraints](2026-12-28-write-together.md#global-constraints) 全部继续有效，另外加这几条：

- **对比、恢复、检查清单都是 `packages/script` 里的纯函数**，主机和页面不另写一份。
- **状态变化都带条件**：只有现在还是预期的状态才改，否则提示「状态已经变了」。每次变化记下谁、什么时候。
- **锁定要在主机上生效**：已批准或正在批准时，谁的改动都不收，包括刚登录、连接还没建好的人。
- **版本和评论不影响保存**：存自动版本失败只写日志，不能让「已保存」变成失败。
- **日志不写内容**：评论和版本的文字都不进日志。
- **一组写入只用 `tx`**：在 `db.$transaction(async (tx) => …)` 里不能用外面的 `db`，会互相等到超时。
- 已经提交过的迁移 `0001_init` 不改，新表加在 `0002_comments`、`0003_versions`。

---

## 怎么用这份计划

- 这份计划在写它的同一个会话里接着做，所以只写约定、难点的做法和每个任务要证明什么，不把整份代码再抄一遍。代码以每个任务的提交为准。
- 按顺序做，前一个提交了再做下一个。先写测试，确认它在旧代码上失败，再写实现。
- 分支：`comments-versions-approval`，从 `main` 建。做完停下，不合并、不推送。

## 做完能做什么

- 选中一段文字或点镜头上的评论按钮，写评论、回复、标记已解决。三种视图都能看到每一镜有几条没解决的评论。镜头移走，评论跟着走；原文删了，评论还在，能看到当时写的是什么。
- 主机自动存版本，也可以随时手动存一个并起名。任选两个版本，按镜看新增、删除、移动和改动，改动的字标出增删。能恢复到旧版本，恢复前的内容也留着。
- 编辑提交批准，管理员批准。批准后所有人只能看和评论，正在写的窗口马上变成只读。要改就由管理员退回草稿。

还没有的：桌面应用、开机启动、自动备份、换主机地址，在第三份计划。

## 要做的几个决定

设计文档没有写到的细节，这里定下来：

| 问题 | 做法 | 为什么 |
|---|---|---|
| 版本存什么 | 整份内容的 JSON，不存协作数据 | 体积小，能直接对比，协作库以后换版本也读得出来 |
| 导入和复制的剧本 | 建好时就存第一个版本 | 原稿随时找得回来 |
| 「离上一个版本超过 30 分钟」什么时候看 | 主机每 3 秒看一次，不等下一次改动 | 不然午休回来误删一格，存下的是删掉以后的样子 |
| 90 天以前的自动版本 | 每次存新版本时顺手删，但最近的一个留着 | 隔很久再打开的剧本，还能回到改之前 |
| 恢复时别人正在写 | 不锁，先点名提醒。存「恢复前」的版本和换内容之间不留空隙，中间有人写了就重新存一次 | 锁住会让别人那一瞬间打的字被拒收 |
| 恢复以后的撤销 | 各个窗口清空撤销记录，并提示是谁恢复的 | 接着撤销会把删掉的镜再变出来一份 |
| 已解决的评论 | 要先重新打开才能回复 | 不然新回复藏在「已解决」里没人看到 |
| 删掉主评论，但有别人的回复 | 留着位置，写「这条评论已删除」 | 别人的话不能跟着没掉 |
| 评论的原文 | 选中了就存选中的字，没选就存这一块开头的字，最多 200 字 | 原文删掉后还认得出说的是哪里 |

## 文件分布

「任务」一列是新建或修改这个文件的任务。

| 文件 | 职责 | 任务 |
|---|---|---|
| `packages/contract/src/common.ts` | 评论、版本名的输入限制 | 1、4 |
| `packages/contract/src/routes.ts` | 评论、版本、批准的接口 | 1、4、6 |
| `packages/contract/src/collab.ts` | 「评论变了」「版本变了」「恢复了」的通知，状态 | 1、4、6 |
| `packages/script/src/order.ts` | 找出顺序没变的部分，对比和恢复共用 | 3 |
| `packages/script/src/compare.ts` | 两份内容差在哪 | 3 |
| `packages/script/src/rewrite.ts` | 把旧内容写回协作数据，没变的块不动 | 3 |
| `packages/script/src/outline.ts` | 提交前的检查清单 | 7 |
| `apps/server/src/db/queue.ts` | 一组写入没结束时，别的读写排队 | 1 |
| `apps/server/prisma/schema.prisma`、`migrations/0002_comments`、`migrations/0003_versions` | 新表 | 1、4 |
| `apps/server/src/comments/routes.ts` | 评论的接口和权限 | 1 |
| `apps/server/src/versions/versions.ts` | 存版本、过期清理、该不该自动存 | 4 |
| `apps/server/src/versions/routes.ts` | 版本列表、手动存、取内容、恢复 | 4 |
| `apps/server/src/scripts/review.ts` | 提交、撤回、批准、退回 | 6 |
| `apps/server/src/scripts/routes.ts` | 导入和复制时存第一个版本；改名、删除和批准不冲突 | 4、6 |
| `apps/server/src/collab/collab.ts` | 通知、自动存版本、恢复、锁定 | 1、4、6 |
| `apps/web/src/script/session.ts` | 收新通知，记住状态 | 2、5、7 |
| `apps/web/src/script/page.tsx`、`top-bar.tsx` | 右侧面板、状态、按钮 | 2、5、7 |
| `apps/web/src/script/places.ts` | 每个内容块现在在哪 | 2 |
| `apps/web/src/script/comments/` | 评论面板 | 2 |
| `apps/web/src/script/history/` | 版本面板、对比弹窗 | 5 |
| `apps/web/src/script/review.tsx` | 状态标签、提交和批准的弹窗 | 7 |
| `apps/web/src/script/editor/`、`styles/editor.css`、`board.tsx` | 评论按钮和数量，选中文字后的「评论」 | 2 |

## 数据表

```prisma
model Comment {
  id           String    @id
  scriptId     String
  /// 回复的是哪条评论。空表示这条就是开头的那条。
  parentId     String?
  /// 挂在哪个内容块上、当时的原文。只有开头的那条有。
  blockId      String?
  quote        String?
  body         String
  authorId     String
  createdAt    DateTime
  resolvedAt   DateTime?
  resolvedById String?
  deletedAt    DateTime?
}

enum VersionKind { auto manual before_restore approval }

model Version {
  id          String      @id
  scriptId    String
  kind        VersionKind
  name        String?
  /// 整份内容的 JSON。
  content     String
  format      Int
  createdById String
  createdAt   DateTime
}

enum EventAction { submit withdraw approve reopen restore }

model ScriptEvent {
  id        String      @id
  scriptId  String
  action    EventAction
  userId    String
  /// 批准时存下的，或者恢复到的版本。那个版本过期清掉后为空。
  versionId String?
  createdAt DateTime
}
```

三张表都跟着剧本一起删（`onDelete: Cascade`）。

## 接口

| 名字 | 地址 | 至少要的身份 | 收什么 |
|---|---|---|---|
| `comments` | `GET /api/scripts/:id/comments` | 只读 | |
| `createComment` | `POST /api/scripts/:id/comments` | 只读 | `blockId`、`quote`、`body` |
| `replyComment` | `POST /api/comments/:id/replies` | 只读 | `body` |
| `editComment` | `PATCH /api/comments/:id` | 只读，只能改自己的 | `body` |
| `resolveComment` | `POST /api/comments/:id/resolve` | 只读，要是管理员、编辑或作者 | `resolved` |
| `deleteComment` | `DELETE /api/comments/:id` | 只读，要是管理员或作者 | |
| `history` | `GET /api/scripts/:id/history` | 只读 | |
| `saveVersion` | `POST /api/scripts/:id/versions` | 编辑 | `name` |
| `version` | `GET /api/versions/:id` | 只读 | |
| `restoreVersion` | `POST /api/versions/:id/restore` | 编辑 | |
| `submitScript`、`withdrawScript` | `POST /api/scripts/:id/submit`、`…/withdraw` | 编辑 | |
| `approveScript`、`reopenScript` | `POST /api/scripts/:id/approve`、`…/reopen` | 管理员 | |

协作通知新增：`{t:'comments'}`、`{t:'history'}`、`{t:'restored', by}`；`state` 里加 `status`。页面收到 `state` 时也重新取评论和版本，断线期间漏掉的通知靠它补上。

## 任务一览

### Task 1: 评论（主机）

- [x] **Step 1: 一组写入没结束时，别的读写排队**
  - 问题：数据库组件只有一个连接。一组写入中途失败撤回时，同一瞬间别的请求写的东西也会跟着没掉，而对方已经收到「成功」。
  - 测试（`test/db.test.ts`）：一组写入开始后停一会儿再失败，期间另外写一条，最后那条还在。先确认旧代码上失败。
  - 做法（`src/db/queue.ts`）：继承数据库组件，单条语句和整组写入排在同一个队伍里。
- [x] **Step 2: 表、约定、接口的测试**
  - `test/comments.test.ts`：三种身份都能评论和回复；只能改自己的，管理员能删任何人的；谁能标记已解决；已解决的不能回复；删掉主评论后有回复的留位置、没有回复的整条不见；已批准的能评论，回收站里的不能；彻底删除时一起删；开着的窗口马上收到通知。
- [x] **Step 3: 实现，检查并提交**

### Task 2: 评论（页面）

- [x] **Step 1: 浏览器测试**
  - `e2e/comments.spec.ts`：选中文字评论，面板里看到原文，另一个窗口马上看到；回复、改、删、标记已解决、重新打开；三种视图都有数量；移动镜头后评论跟着走；删掉那一镜后归到「原文已删除」；只读的人和已批准的剧本也能选中文字评论；点评论跳到那一镜；写到一半切走再回来，字还在。
- [x] **Step 2: 编辑器里的按钮和数量**
  - `BlocksState` 加 `comments: ReadonlyMap<string, number>`，编号对应没解决的条数。镜和格是单独的按钮（只读时「…」菜单不显示，不能放在菜单里），说明文字用 `data-comments` 由样式画在右边。
  - 选中文字后，旁边出现「评论」按钮。只读时也要能用。
- [x] **Step 3: 右侧面板**
  - `placesOf(doc, outline): Map<string, Place>`，`Place = { order, label }`。评论按 `order` 分组，找不到的归到「原文已删除」。
- [x] **Step 4: 检查并提交**

### Task 3: 对比和写回

- [x] **Step 1: 测试**
  - `test/compare.test.ts`：新增、删除、改动、移动各一条；整格移动只算格移动，里面的镜不算；取消一格、插入一格时里面的镜不算移动；时长、景别、参考图、各类文字；只改了格式；空行不算；列表和表格里的文字；同一份内容比出来没有变化；随机改 300 次，新增、删除、移动、没变的加起来正好是全部内容块。
  - `test/rewrite.test.ts`：随机两份内容互相换 300 次，换完和目标完全一样；没变的块还是原来那一块，别人同时在里面打的字还在；编号不重复。
- [x] **Step 2: 实现**

```ts
// compare.ts
export interface TextPart { type: 'same' | 'added' | 'removed'; text: string }
export function compareText(before: string, after: string): TextPart[]

export interface Change {
  /** 只用来区分各条。 */
  key: string
  /** 「第 3 镜」「格」「说明文字」 */
  title: string
  kind: 'added' | 'removed' | 'changed' | 'same'
  /** 移动过的写原来在哪，例如「A · 室内 第 3 镜」。 */
  movedFrom: string | null
  details: { label: string; parts: TextPart[] }[]
  /** 字没变，只改了粗体、标题级别这些。 */
  formatOnly: boolean
  /** details 里没有文字时，写出开头几个字，好认出是哪一块。 */
  hint: string
}
export interface ChangeGroup { title: string; changes: Change[] }
export interface Comparison { groups: ChangeGroup[]; added: number; removed: number; moved: number; changed: number }
export function compareScripts(before: PMNode, after: PMNode): Comparison

// rewrite.ts
export function rewriteContent(ydoc: Y.Doc, target: PMNode): void
```

  - 怎么算移动：先看两边都有的格，顺序变了的格算移动。其他内容块归到它前面最近的、两边都有的格；换了格，或者在同一格里顺序变了，才算移动。
  - 字的对比按字来，两处改动中间不到三个字的相同部分并进改动里，不然大改的一段会碎得没法读。
  - 写回：最外层按编号对应，顺序没变的块留着，里面不一样的原地改，其余删掉重放。

- [x] **Step 3: 检查并提交**

### Task 4: 版本（主机）

- [x] **Step 1: 测试**
  - `test/versions.test.ts`：导入时存第一个版本，空白的不存；隔了 30 分钟而且有改动才自动存，没改动不存；最后一个能写的人离开时存，还有只读的人开着也存；主机正常退出时也存；手动存、起名；90 天以前的自动版本清掉，手动和批准的留着，最近的一个留着；恢复后内容和那个版本完全一致，恢复前的内容在「恢复前」版本里；别人不停打字时恢复，存下的和换掉的对得上；已批准的不能恢复；只读的人能看不能存和恢复；存版本失败不影响保存。
- [x] **Step 2: 实现**

```ts
// versions.ts
export async function addVersion(db, version: { id?; scriptId; kind; name?; content; userId }): Promise<string>
export async function autoVersion(db, { scriptId, content, userId, isUrgent }): Promise<boolean>
// collab.ts
announce(scriptId: string, message: ServerMessage): void
restore(scriptId: string, by: Person, content: string): Promise<void>
```

  - `Tracking` 加 `savedRev`、`versionRev`。只打开没改过的，不写库，不动「最后修改时间」。
- [x] **Step 3: 检查并提交**

### Task 5: 版本（页面）

- [x] **Step 1: 浏览器测试**
  - `e2e/versions.spec.ts`：存一个版本，改几处，和现在对比，看到新增、删除、改动的字；换成比较两个旧版本；恢复，另一个窗口同时变回去并看到是谁恢复的；接着撤销不会多出一份；再恢复「恢复前」的版本能找回来；只读的人看不到存和恢复的按钮。
- [x] **Step 2: 时间线面板、对比弹窗**
- [x] **Step 3: 检查并提交**

### Task 6: 批准（主机）

- [x] **Step 1: 测试**
  - `test/review.test.ts`：四种变化各自要什么状态、什么身份，不对就说清楚；每次都留记录；批准的一瞬间正在写的窗口 1 秒内变只读，之后发来的不收，批准版本和硬盘上的内容一致；登录过了、连接还没建好的人也写不进来；批准中途写不进硬盘，自动解锁，那一瞬间没收下的字补送成功；两个管理员同时批准只成一个；批准后改不了名、改不了目标时长、删不掉；退回后接着能写，批准版本还在。
- [x] **Step 2: 实现**

```ts
// collab.ts
approve(scriptId: string, userId: string, finish: (content: string) => Promise<void>): Promise<void>
reopen(scriptId: string, userId: string, finish: () => Promise<void>): Promise<void>
```

  - 批准的顺序：锁住并把现有连接改为只读 → 马上存好 → 一组写入里存批准版本、改状态、记一笔 → 通知。哪一步失败都解锁。
  - 每条消息处理之前再看一次锁，堵住「登录时还能写」的空子。
- [x] **Step 3: 检查并提交**

### Task 7: 批准（页面）

- [x] **Step 1: 测试**
  - `packages/script/test/outline.test.ts` 加检查清单；`e2e/review.spec.ts`：编辑提交，弹窗列出时长不对的格、没填时长的镜、画面空的镜、谁正在写，点一条跳过去；撤回；管理员批准，另一个窗口 1 秒内变只读并看到提示，还能评论；退回后接着写。
- [x] **Step 2: 状态标签、按钮、弹窗**
- [x] **Step 3: 检查并提交**

### Task 8: 收尾

- [x] 速度：300 镜、每镜都有评论时，每次按键的处理时间中位数仍低于 50 毫秒。
- [x] 版本号改成 0.2.0，开着的旧页面连上新主机会自动刷新。
- [x] 请没有参与的 AI 按设计文档检查一遍，改好发现的问题。
- [x] 更新 README 和设计文档，全套检查，提交。

## 对照设计文档

| 设计文档 | 在哪个任务 |
|---|---|
| 9 身份和权限：评论、版本、批准几行 | 1、4、6 |
| 10.1 评论 | 1、2 |
| 10.2 版本：自动存的四个时机、手动、保留多久、对比、恢复 | 3、4、5 |
| 10.3 批准：状态变化、检查清单、锁定、记录 | 6、7 |
| 6.2 顶栏的状态、评论、版本 | 2、5、7 |
| 11.5 锁定的顺序 | 6 |
| 11.7 三张新表 | 1、4 |
| 13 日志不写内容 | 1、4 |
| 15.2 第 9、10、11、14 条 | 6、4、8 |
