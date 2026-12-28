# 能多人写剧本 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出第一个能用的版本：一台电脑当主机，同事在浏览器里打开加入链接，就能几个人一起写同一份剧本；剧本、分镜表、故事板是同一份内容。

**Architecture:** 一个 pnpm 工作区，分四个包：剧本规则（纯函数）、页面和主机之间的约定、主机、页面。主机用一个端口提供页面、接口（Hono）和多人协作（Hocuspocus），数据存在 SQLite 里。内容是一份 Yjs 协作数据，几个人的改动自动合并；剧本视图和分镜表是同一个 Tiptap 编辑器，只换排版。

**Tech Stack:** TypeScript 6、Node 24、pnpm 11、React 19、Vite 8、Tailwind v4、Radix、Tiptap 3、Yjs、Hocuspocus 4、Hono 5、Prisma 7、SQLite、Zod 4、Vitest 5、Playwright。

**设计文档：** [2026-12-28-script-app-design.md](../specs/2026-12-28-script-app-design.md)。这是 16.1 里三份计划的第一份。

## Global Constraints

- **语言**：全部用 TypeScript，`strict` 打开。Node 24 以上直接运行 `.ts` 文件，引用时带 `.ts` 后缀，不写 `enum` 和构造函数参数属性。
- **版本**：pnpm 11.1.2。依赖写死版本号，不带 `^`。不加这份计划以外的依赖。
- **类型只有一个来源**：接口在 `packages/contract`，剧本结构在 `packages/script`，数据库类型由 Prisma 生成，别处不另写一份。
- **`packages/script` 只有纯函数**，不碰网络、数据库和界面。
- **文档结构**（设计文档 11.4）：
  - 镜允许为空，同类文字允许有多段，顺序随意；不认识的类型按备注显示。规则写严了，协作库会把不合规则的内容直接删掉。
  - 每个属性只放一个简单值，不放数组和对象。
  - 改类型只改 `kind`，不换节点。
  - `field` 里不放换行节点，另起一段就是新的 `field`。
  - 镜号、合计不存进文档，一律用 `buildOutline` 算。
  - 初始内容只由主机写一次，页面不写。
  - 文档带格式号，现在是 1。结构有不兼容的变化才加 1。
- **移动、复制、删除、批量修改、参考图换序直接改协作数据**，不经过编辑器。
- **别人 30 秒内改过的镜**不能移动、删除、分开，里面的字可以改。
- **「已保存」只在写进主机硬盘之后显示。**
- **安全**：除页面文件、健康检查、加入和本机进入外，每个请求都要登录；修改类请求核对来源；接口不接受本机路径；登录密钥和邀请码只存摘要；日志里不写剧本内容、登录密钥和邀请码。
- **内网 HTTP**：浏览器会禁用 `crypto.randomUUID` 和 `navigator.clipboard`。编号用 `newId()`，复制用 `copyText()`。
- **端口**：主机默认 5190，被占用时说明原因并退出，不自动换。开发时页面在 5193。
- **没有环境变量**，所以没有 `.env.example`。主机只认 `--data`、`--port`、`--owner-key` 三个参数。
- **界面只有中文**，用词照设计文档第 3 节：项目、剧本、格、镜、说明文字、主机、邀请码。报错要写清楚发生了什么、怎么办。
- **颜色**只用 `tokens.css` 里的变量，深色和浅色都要看得清。
- **改数据表**要加新的迁移文件并提交，已经提交过的迁移不再改。
- **真实剧本不进仓库**，测试只用文字打乱过的样本。
- **提交**用 Conventional Commits，说明写中文。提交前的检查不过就修，不用 `--no-verify` 跳过。
- **不推送。** 建 GitHub 仓库之前先问用户。

---

## 怎么用这份计划

- 每个任务的全部内容在单独的文件里：要改的文件、用到和提供的接口、每一步的完整代码、命令和预期。本文只放全局的内容。
- 按顺序做，前一个提交了再做下一个。交给子代理时，把 `task-NN.md` 的路径和上面的 Global Constraints 一起给它，不用运行 `task-brief`，也不用把 19 个文件都读一遍。
- 需要 Node 24、pnpm 11、Git 和 Chrome。第 1 个任务会建好仓库和 `write-together` 分支，代码都写在这个分支上。
- `take.mjs` 能把某一步的代码原样写进项目，省得照抄：`node docs/superpowers/plans/2026-12-28-write-together/take.mjs <任务> <步骤>`。
- 代码已经全部跑通。写计划时把 19 个任务照着做过一遍：第 1～10 个从空文件夹开始连着做，后面的分几段，每段从前一个任务的结果接着做。「先失败、后通过」和每一步的预期都核对过。命令的结果和预期对不上时，先查原因，不要改测试去凑。

## 做完能做什么

- 一台电脑运行 `pnpm build` 和 `pnpm start` 当主机，同事用浏览器打开邀请链接，填一次就加入，以后自动登录。
- 建项目和剧本，导入「纯剧本」格式的 Markdown，几个人同时写，能看到别人的光标和名字。
- 在剧本、分镜表、故事板之间切换，停在同一镜。
- 放参考图，导出 Markdown 和 Excel，删掉的能从回收站恢复。

还没有的：评论、版本和批准在第二份计划；桌面应用、开机启动、自动备份、换主机地址在第三份计划。

**自动备份做好之前**，重要的剧本要随时导出 Markdown 留底，或者停掉主机后复制整个数据文件夹（默认是用户目录下的 `juben`）。

## 技术验证的结果

设计文档 16.2 要求先验证风险最大的几件事。写这份计划时，在一台 Mac 上用真的主机和 Chrome 做完了：

| 要过的关 | 结果 |
|---|---|
| 单元格里用中文输入法，同时有人在别处编辑 | 用程序模拟拼音输入，通过。真人打字、Windows 的微软拼音还没有试 |
| `Tab` 换单元格、长文字收起和展开 | 通过 |
| 拖动镜头时别人在另一镜打字 | 通过，字还在原来那一镜 |
| 300 镜时打字不卡 | 通过。306 镜 0.44 秒打开，每次按键的处理时间中位数约 5 毫秒，要求是 50 毫秒以内 |
| 断网 60 秒 | 通过。电脑知道断网时立刻锁住；主机没反应时 8.9 秒锁住；恢复后最多 2.3 秒能接着写，断网前后写的都在 |
| Prisma 加 SQLite 能建库、升级、读写，保存 1 MB 不超过 50 毫秒 | 在 Node 24 里通过。保存 200 次，中位数 3.0 毫秒，最慢 6.3 毫秒。备份和打包成应用后的情况还没有试，放在第三份计划的第一步 |

结论：编辑器和数据库都按设计来，不用换方案。

## 文件分布

「任务」一列是新建或修改这个文件的任务。

### 仓库根目录

| 文件 | 职责 | 任务 |
|---|---|---|
| `package.json` | 命令，以及开发工具的版本 | 1、6、9、11 |
| `pnpm-workspace.yaml` | 工作区，指定 better-sqlite3 的版本，允许谁运行安装脚本 | 1 |
| `tsconfig.base.json` | 各包共用的 TypeScript 设置 | 1 |
| `vitest.config.ts` | 自动测试的范围和时限 | 1 |
| `eslint.config.js` | 代码检查规则 | 1 |
| `.prettierrc.json` | 排版规则 | 1 |
| `.prettierignore` | 不排版的文件 | 1 |
| `.gitignore` | 不进仓库的文件 | 1 |
| `.husky/pre-commit` | 提交前自动检查，不过不许提交 | 1 |
| `TECH_STACK.md` | 公司技术栈规范，原样复制 | 1 |
| `README.md` | 怎么开发、怎么当主机用、代码在哪 | 19 |
| `.github/workflows/ci.yml` | 在 Windows、Mac、Linux 上自动检查 | 19 |

### packages/script：剧本规则，只有纯函数

| 文件 | 职责 | 任务 |
|---|---|---|
| `package.json` | 规则包的依赖 | 1 |
| `tsconfig.json` | 这个包的 TypeScript 设置 | 1 |
| `src/index.ts` | 规则包的入口 | 1、2、3、4 |
| `src/ids.ts` | 生成永久编号 | 1 |
| `src/kinds.ts` | 镜里文字的类型、景别，从文字里认景别 | 1 |
| `src/seconds.ts` | 时长的读写和相加 | 1 |
| `src/nodes.ts` | 剧本的文档结构，编辑器和主机共用 | 1 |
| `src/outline.ts` | 从文档算出格、镜号、合计 | 1 |
| `src/markdown/syntax.ts` | 「纯剧本」格式里各种行的写法，导入导出共用 | 2 |
| `src/markdown/inline.ts` | 一行之内的加粗、斜体、链接 | 2、3 |
| `src/markdown/notes.ts` | 说明文字：段落、标题、列表、引用、表格 | 2、3 |
| `src/markdown/import.ts` | Markdown 变成剧本 | 2 |
| `src/markdown/export.ts` | 剧本变成 Markdown | 3 |
| `src/ydoc.ts` | 协作数据的创建、读取、补编号 | 4 |
| `src/blocks.ts` | 移动、复制、删除、批量改、参考图，直接改协作数据 | 4 |
| `src/undo.ts` | 只撤自己的操作，保住别人写的字 | 4 |
| `test/build.ts` | 测试里拼文档的小工具 | 1 |
| `test/outline.test.ts` | 时长、景别、镜号、合计 | 1 |
| `test/story.ts` | 读测试样本或本机的真实剧本 | 2 |
| `test/import.test.ts` | 导入和粘贴的识别规则 | 2 |
| `test/random.ts` | 随机生成剧本，用来查往返 | 3 |
| `test/export.test.ts` | 导出，以及导出再导入不变 | 3 |
| `test/peers.ts` | 模拟几个人同时改 | 4 |
| `test/collab.test.ts` | 同时改、移动、撤销 | 4 |

### packages/contract：页面和主机之间的约定

| 文件 | 职责 | 任务 |
|---|---|---|
| `package.json` | 约定包的依赖 | 5 |
| `tsconfig.json` | 这个包的 TypeScript 设置 | 5 |
| `src/index.ts` | 约定包的入口 | 5 |
| `src/common.ts` | 身份、状态、输入限制、错误码 | 5 |
| `src/routes.ts` | 每个接口的路径、身份要求、收什么、回什么 | 5 |
| `src/collab.ts` | 协作通知的格式和各种间隔 | 5 |
| `src/client.ts` | 按约定调用接口，页面和测试共用 | 5 |
| `test/contract.test.ts` | 约定本身的检查 | 5 |

### apps/server：主机

| 文件 | 职责 | 任务 |
|---|---|---|
| `package.json` | 主机的依赖 | 6 |
| `tsconfig.json` | 这个包的 TypeScript 设置 | 6 |
| `prisma.config.ts` | Prisma 命令行的设置 | 6 |
| `prisma/schema.prisma` | 数据表 | 6 |
| `prisma/migrations/0001_init/migration.sql` | 第一次建表 | 6 |
| `prisma/migrations/migration_lock.toml` | Prisma 要求的标记文件 | 6 |
| `src/db/migrate.ts` | 主机启动时自己升级数据库 | 6 |
| `src/db/open.ts` | 占住数据文件夹、升级、打开数据库 | 6 |
| `src/errors.ts` | 能直接给用户看的错误 | 7 |
| `src/http.ts` | 按约定注册接口：核对来源和身份、校验、统一错误格式 | 7 |
| `src/services.ts` | 各接口共用的东西，主机的几项设置 | 7、9、10 |
| `src/server.ts` | 把各部分装在一起，启动和关闭主机 | 7、8、9、10、11 |
| `src/auth/secrets.ts` | 随机密钥和摘要 | 7 |
| `src/auth/session.ts` | 从 cookie 认出是谁、哪台电脑 | 7 |
| `src/auth/routes.ts` | 首次设置、用邀请码加入、我是谁 | 7 |
| `src/members/addresses.ts` | 这台主机的内网地址 | 7 |
| `src/members/colors.ts` | 每个人的颜色 | 7 |
| `src/members/routes.ts` | 成员、邀请、停用、让某台电脑退出 | 7、9 |
| `src/projects/routes.ts` | 项目：列表、新建、改名、删到回收站 | 8、9 |
| `src/scripts/excel.ts` | 分镜表 Excel | 8 |
| `src/scripts/routes.ts` | 剧本：列表、新建、导入、改名、移动、复制、回收站、导出 | 8、9 |
| `src/collab/collab.ts` | 多人协作：登录、只读、保存、重试、心跳 | 9 |
| `src/assets.ts` | 参考图的上传、存放、下载 | 10 |
| `src/main.ts` | 命令行入口 | 9、11 |
| `test/temporary.ts` | 临时文件夹，测试结束自动清理 | 6 |
| `test/db.test.ts` | 建库、升级、撤回、占用 | 6 |
| `test/harness.ts` | 启动真实主机，用几台「电脑」访问它 | 7、8 |
| `test/members.test.ts` | 设置、邀请、身份、停用、伪造请求 | 7 |
| `test/scripts.test.ts` | 项目、剧本、回收站、导出的接口 | 8 |
| `test/peer.ts` | 模拟一个打开剧本的窗口 | 9 |
| `test/collab.test.ts` | 同时写、只读、停用、保存 | 9 |
| `test/retry.test.ts` | 保存失败后自动重试 | 9 |
| `test/restart.test.ts` | 强制结束和正常退出都不丢字 | 9 |
| `test/assets.test.ts` | 图片的上传、格式、大小、权限 | 10 |

### apps/web：页面

| 文件 | 职责 | 任务 |
|---|---|---|
| `package.json` | 页面的依赖 | 11 |
| `tsconfig.json` | 这个包的 TypeScript 设置 | 11 |
| `index.html` | 页面外壳 | 11 |
| `public/icon.svg` | 图标 | 11 |
| `vite.config.ts` | 打包和开发时的转发 | 11 |
| `playwright.config.ts` | 浏览器测试的设置 | 11 |
| `src/env.d.ts` | 声明打包时写进页面的版本号 | 11 |
| `src/main.tsx` | 页面入口 | 11、18 |
| `src/app.tsx` | 网址对应哪个页面，没登录时去哪 | 11、12、14 |
| `src/styles/tokens.css` | 颜色，深浅两套，沿用 Atelier | 11 |
| `src/styles/index.css` | 全局样式 | 11、14 |
| `src/styles/editor.css` | 剧本视图和分镜表的排版 | 14、15、16、18 |
| `src/lib/api.ts` | 调用接口、统一提示错误 | 11 |
| `src/lib/cn.ts` | 合并样式类名 | 11 |
| `src/lib/files.ts` | 复制文字、下载文件、读文字文件 | 11、12、17 |
| `src/lib/format.ts` | 日期和时间的写法 | 11、14 |
| `src/lib/me.ts` | 当前登录的人 | 11 |
| `src/lib/preferences.ts` | 只影响这台电脑的设置 | 11、16 |
| `src/components/ask.tsx` | 确认和填一行字的弹窗 | 11 |
| `src/components/avatar.tsx` | 人的头像 | 11 |
| `src/components/notice.tsx` | 整页的提示 | 11 |
| `src/components/shell.tsx` | 首页、成员、回收站共用的外框 | 11、12 |
| `src/components/ui/button.tsx` | 按钮 | 11 |
| `src/components/ui/dialog.tsx` | 弹窗 | 11 |
| `src/components/ui/icon.tsx` | 图标 | 11 |
| `src/components/ui/input.tsx` | 输入框、下拉框、表单项 | 11、12 |
| `src/components/ui/menu.tsx` | 菜单 | 11、12、15 |
| `src/pages/enter.tsx` | 首次设置和加入 | 11 |
| `src/pages/projects.tsx` | 首页：项目卡片 | 11 |
| `src/pages/members.tsx` | 成员页 | 11 |
| `src/pages/scripts.tsx` | 项目页：剧本列表 | 12 |
| `src/pages/import-dialog.tsx` | 导入弹窗和预览 | 12 |
| `src/pages/trash.tsx` | 回收站 | 12 |
| `src/script/page.tsx` | 剧本页：三个视图、提示条、底部合计 | 14、15、16、17、18 |
| `src/script/top-bar.tsx` | 顶栏：剧本名、视图、保存状态、在线的人 | 14、16、17 |
| `src/script/tools.tsx` | 格标签、工具按钮、「…」菜单、批量条 | 14、15、16、17、18 |
| `src/script/provider.ts` | 和主机的连接，拼字时暂缓合并 | 14 |
| `src/script/session.ts` | 一份打开的剧本：连接、保存状态、在线的人、升级 | 14 |
| `src/script/board.tsx` | 故事板 | 17 |
| `src/script/export.ts` | 导出和复制 Markdown、下载 Excel | 17 |
| `src/script/images.ts` | 上传参考图、做缩略图 | 18 |
| `src/script/images-dialog.tsx` | 一镜的参考图弹窗 | 18 |
| `src/script/editor/commands.ts` | 编辑命令：回车、退格、切镜、换单元格，不依赖界面 | 13、15、18 |
| `src/script/editor/editor.ts` | 组装编辑器，接上协作和页面 | 14、15、16、17、18 |
| `src/script/editor/blocks.ts` | 把镜号、合计、谁在写、勾选挂到内容块上 | 14、16 |
| `src/script/editor/views.ts` | 镜、格、说明文字在页面上的样子 | 14、15、16、18 |
| `src/script/editor/dom.ts` | 编辑器里建网页元素的小工具 | 14、15、16、18 |
| `src/script/editor/guards.ts` | 拦下会弄丢别人正在写的内容的操作 | 14、15 |
| `src/script/editor/input-rules.ts` | 输入「镜头：」「1（2.5s）」时自动识别 | 14 |
| `src/script/editor/writing.ts` | 告诉别人我正在写哪一镜 | 14 |
| `src/script/editor/actions.ts` | 整镜、整格的移动、复制、删除、批量改 | 15、16、18 |
| `src/script/editor/columns.ts` | 分镜表有哪几列、多宽 | 16、18 |
| `src/script/editor/drag.ts` | 拖动把手换位置 | 16 |
| `src/script/editor/paste.ts` | 粘贴：认镜头标记、图片、旧格式 | 18 |
| `test/commands.test.ts` | 编辑命令 | 13 |
| `e2e/host.ts` | 每条测试一台全新的主机和几个人的窗口 | 11 |
| `e2e/samples.ts` | 测试用的剧本 | 11 |
| `e2e/editor.ts` | 在编辑器里找镜、放光标、比较两个窗口 | 14、16、17 |
| `e2e/team.spec.ts` | 设置、邀请、停用、断开主机 | 11 |
| `e2e/library.spec.ts` | 剧本列表、导入、回收站 | 12 |
| `e2e/writing.spec.ts` | 一个人写：回车、退格、切镜、时长 | 14 |
| `e2e/together.spec.ts` | 几个人同时写、断线、撤销、只读 | 14 |
| `e2e/blocks.spec.ts` | 移动、复制、删除、取消格 | 15 |
| `e2e/table.spec.ts` | 分镜表：Tab、展开、拖动、批量 | 16 |
| `e2e/views.spec.ts` | 换视图、故事板、导出 | 17 |
| `e2e/images.spec.ts` | 参考图 | 18 |
| `e2e/paste.spec.ts` | 粘贴带镜头标记的文字 | 18 |
| `e2e/speed.spec.ts` | 300 镜的打开和打字速度 | 19 |

## 任务一览

### Task 1: 工作区、剧本结构、镜号和合计

- [x] 内容：[2026-12-28-write-together/task-01.md](2026-12-28-write-together/task-01.md)
- 做完能看到：项目能装依赖、跑测试。给一份剧本，能算出每格的镜号、合计和目标、几镜没填时长，能从文字里认出景别。
- 怎么验证：`pnpm test`，13 条。

### Task 2: 导入 Markdown

- [x] 内容：[2026-12-28-write-together/task-02.md](2026-12-28-write-together/task-02.md)
- 做完能看到：三份「纯剧本」格式的稿子能认出格、镜、时长、景别，认不出的内容都留在说明文字里，一行不丢。
- 怎么验证：`pnpm test`，新增 12 条。

### Task 3: 导出 Markdown，往返不变

- [x] 内容：[2026-12-28-write-together/task-03.md](2026-12-28-write-together/task-03.md)
- 做完能看到：导出再导入，格、镜、时长、景别和文字都不变；三份样本导出后和原稿逐字一致。
- 怎么验证：`pnpm test`，新增 21 条，其中一条随机生成 3000 份剧本查往返。

### Task 4: 协作数据的移动、批量修改和撤销

- [x] 内容：[2026-12-28-write-together/task-04.md](2026-12-28-write-together/task-04.md)
- 做完能看到：几个人同时改同一份数据不会互相弄丢：移动时别人打的字还在原来那一镜；撤销只撤自己的。
- 怎么验证：`pnpm test`，新增 21 条。

### Task 5: 页面和主机之间的约定

- [x] 内容：[2026-12-28-write-together/task-05.md](2026-12-28-write-together/task-05.md)
- 做完能看到：每个接口的路径、身份要求、收什么、回什么都只写在一处，主机照它校验，页面照它调用。
- 怎么验证：`pnpm test`，新增 7 条。

### Task 6: 数据库

- [x] 内容：[2026-12-28-write-together/task-06.md](2026-12-28-write-together/task-06.md)
- 做完能看到：主机第一次启动自己建库，以后启动自己升级；升级失败整体撤回；同一份数据不会被两个主机同时写。
- 怎么验证：`pnpm test`，新增 6 条。

### Task 7: 登录、邀请和成员

- [x] 内容：[2026-12-28-write-together/task-07.md](2026-12-28-write-together/task-07.md)
- 做完能看到：主机能启动。第一位管理员设置团队，生成邀请码；同事用邀请码加入后自动登录；能改身份、停用、让某台电脑退出。
- 怎么验证：`pnpm test`，新增 9 条，都通过真实网络请求访问一台真的主机。

### Task 8: 项目、剧本、回收站和 Excel

- [x] 内容：[2026-12-28-write-together/task-08.md](2026-12-28-write-together/task-08.md)
- 做完能看到：能建项目和剧本，导入 Markdown，改名、移动、复制、删到回收站、恢复、彻底删除，导出分镜表 Excel。
- 怎么验证：`pnpm test`，新增 9 条。

### Task 9: 多人协作和保存

- [x] 内容：[2026-12-28-write-together/task-09.md](2026-12-28-write-together/task-09.md)
- 做完能看到：几台电脑同时改同一份剧本，内容自动合并并写进主机硬盘；主机被强制结束后再启动，大家写的都还在。主机可以用命令启动。
- 怎么验证：`pnpm test`，新增 20 条。

### Task 10: 参考图的上传和下载

- [x] 内容：[2026-12-28-write-together/task-10.md](2026-12-28-write-together/task-10.md)
- 做完能看到：能上传、取回参考图和缩略图；不是图片的、超过 20 MB 的拒收；同一张图只存一份。
- 怎么验证：`pnpm test`，新增 4 条。

### Task 11: 页面框架、加入、项目列表和成员

- [x] 内容：[2026-12-28-write-together/task-11.md](2026-12-28-write-together/task-11.md)
- 做完能看到：在浏览器里打开主机给的链接，设置团队，建项目，生成邀请链接；同事打开链接填一次就进来，以后自动登录。
- 怎么验证：`pnpm e2e`，3 条，用真的浏览器和真的主机。

### Task 12: 剧本列表、导入和回收站

- [x] 内容：[2026-12-28-write-together/task-12.md](2026-12-28-write-together/task-12.md)
- 做完能看到：点进项目看到剧本列表，能导入 Markdown 并先预览；删掉的在回收站里能恢复，彻底删除要再确认。
- 怎么验证：`pnpm e2e`，新增 3 条。

### Task 13: 编辑命令

- [x] 内容：[2026-12-28-write-together/task-13.md](2026-12-28-write-together/task-13.md)
- 做完能看到：回车、退格、切成镜头、换单元格这些规则都写成不依赖界面的函数，每条都有测试。下一个任务把它们接到编辑器上。
- 怎么验证：`pnpm test`，新增 16 条。

### Task 14: 打开剧本，几个人一起写

- [x] 内容：[2026-12-28-write-together/task-14.md](2026-12-28-write-together/task-14.md)
- 做完能看到：点开剧本就能写，几个窗口同时改会自动合并，能看到别人的光标和名字；断网时锁住，恢复后自动接上；顶上显示保存到了哪。
- 怎么验证：`pnpm e2e`，新增 12 条。

### Task 15: 整镜、整格的操作

- [x] 内容：[2026-12-28-write-together/task-15.md](2026-12-28-write-together/task-15.md)
- 做完能看到：镜和格右边的「…」菜单能上移、下移、复制、删除、移到别的格、取消格；`Alt + ↑/↓` 移动当前镜；删除后能点「撤销」。别人正在写的动不了，会提示是谁。
- 怎么验证：`pnpm e2e`，新增 3 条。

### Task 16: 分镜表

- [x] 内容：[2026-12-28-write-together/task-16.md](2026-12-28-write-together/task-16.md)
- 做完能看到：同一份内容换成表格：`Tab` 换单元格，长文字先收起，拖动把手换顺序，勾选几镜一起改景别、移动、复制、删除，列可以自己开关。
- 怎么验证：`pnpm e2e`，新增 7 条。

### Task 17: 故事板、换视图停在同一镜、导出

- [ ] 内容：[2026-12-28-write-together/task-17.md](2026-12-28-write-together/task-17.md)
- 做完能看到：故事板每镜一张卡片，点一下回到分镜表那一镜；换视图停在同一镜；能导出 Markdown 和 Excel，复制一格。
- 怎么验证：`pnpm e2e`，新增 2 条。

### Task 18: 参考图和粘贴

- [ ] 内容：[2026-12-28-write-together/task-18.md](2026-12-28-write-together/task-18.md)
- 做完能看到：每镜能放几张参考图，支持选文件、拖入、粘贴，拖动换顺序；粘贴带镜头标记的文字时，先问按镜头导入还是按普通文字粘贴。
- 怎么验证：`pnpm e2e`，新增 4 条。

### Task 19: 速度、自动检查和说明

- [ ] 内容：[2026-12-28-write-together/task-19.md](2026-12-28-write-together/task-19.md)
- 做完能看到：300 镜的剧本打开和打字都不卡；以后每次提交，GitHub 会在 Windows、Mac、Linux 上自动检查；README 写清楚怎么用。
- 怎么验证：`pnpm e2e`，新增 1 条，共 35 条。

## 和设计文档对照

| 设计文档 | 在哪个任务 |
|---|---|
| 4.1 第一次打开 | [9](2026-12-28-write-together/task-09.md)、[11](2026-12-28-write-together/task-11.md)：用命令启动主机，在浏览器里设置团队。应用里的三个选择在第三份计划 |
| 4.2 加入和登录 | [7](2026-12-28-write-together/task-07.md)、[9](2026-12-28-write-together/task-09.md)、[11](2026-12-28-write-together/task-11.md) |
| 4.3 主机的日常、4.5 主机地址变了 | 第三份计划 |
| 4.4 升级 | [11](2026-12-28-write-together/task-11.md)、[14](2026-12-28-write-together/task-14.md)：页面由主机提供，自动刷新到新版。提示装新安装包在第三份计划 |
| 5 剧本由什么组成 | [1](2026-12-28-write-together/task-01.md)、[2](2026-12-28-write-together/task-02.md)、[14](2026-12-28-write-together/task-14.md) |
| 6.1 首页 | [8](2026-12-28-write-together/task-08.md)、[11](2026-12-28-write-together/task-11.md)、[12](2026-12-28-write-together/task-12.md) |
| 6.2 剧本页 | [14](2026-12-28-write-together/task-14.md)、[15](2026-12-28-write-together/task-15.md)、[17](2026-12-28-write-together/task-17.md)。评论、版本两个入口在第二份计划 |
| 6.3 剧本视图 | [13](2026-12-28-write-together/task-13.md)、[14](2026-12-28-write-together/task-14.md)、[18](2026-12-28-write-together/task-18.md) |
| 6.4 分镜表、6.6 批量操作 | [16](2026-12-28-write-together/task-16.md)、[18](2026-12-28-write-together/task-18.md) |
| 6.5 故事板 | [17](2026-12-28-write-together/task-17.md)、[18](2026-12-28-write-together/task-18.md) |
| 6.7 参考图 | [10](2026-12-28-write-together/task-10.md)、[18](2026-12-28-write-together/task-18.md) |
| 6.8 外观 | [11](2026-12-28-write-together/task-11.md)、[14](2026-12-28-write-together/task-14.md) |
| 7 导入和导出 | [2](2026-12-28-write-together/task-02.md)、[3](2026-12-28-write-together/task-03.md)、[8](2026-12-28-write-together/task-08.md)、[12](2026-12-28-write-together/task-12.md)、[17](2026-12-28-write-together/task-17.md) |
| 8.1 同时写 | [4](2026-12-28-write-together/task-04.md)、[9](2026-12-28-write-together/task-09.md)、[14](2026-12-28-write-together/task-14.md) |
| 8.2 正在写的镜头受保护 | [14](2026-12-28-write-together/task-14.md)、[15](2026-12-28-write-together/task-15.md)、[16](2026-12-28-write-together/task-16.md) |
| 8.3 撤销 | [4](2026-12-28-write-together/task-04.md)、[14](2026-12-28-write-together/task-14.md)、[15](2026-12-28-write-together/task-15.md) |
| 8.4 断线、8.5 保存状态 | [9](2026-12-28-write-together/task-09.md)、[14](2026-12-28-write-together/task-14.md) |
| 9 身份和权限 | [5](2026-12-28-write-together/task-05.md)、[7](2026-12-28-write-together/task-07.md)、[8](2026-12-28-write-together/task-08.md)、[9](2026-12-28-write-together/task-09.md)、[10](2026-12-28-write-together/task-10.md)。评论、版本、批准的权限在第二份计划 |
| 10 评论、版本和批准 | 第二份计划。「已批准就只读、不能改名和删除」的规则已经在 [8](2026-12-28-write-together/task-08.md)、[9](2026-12-28-write-together/task-09.md) |
| 11.1 运行时 | [9](2026-12-28-write-together/task-09.md)、[11](2026-12-28-write-together/task-11.md)：用 Node 直接运行，一个端口。Electron 外壳在第三份计划 |
| 11.4 文档结构、11.6 移动镜头 | [1](2026-12-28-write-together/task-01.md)、[4](2026-12-28-write-together/task-04.md)、[15](2026-12-28-write-together/task-15.md) |
| 11.5 协作服务 | [9](2026-12-28-write-together/task-09.md)、[14](2026-12-28-write-together/task-14.md)。批准的顺序在第二份计划 |
| 11.7 数据表 | [6](2026-12-28-write-together/task-06.md)。`versions`、`script_events`、`comments` 三张表在第二份计划 |
| 12 数据安全 | [6](2026-12-28-write-together/task-06.md)：升级失败整体撤回。备份、恢复、换主机在第三份计划 |
| 13 网络和安全 | [7](2026-12-28-write-together/task-07.md)、[9](2026-12-28-write-together/task-09.md)、[10](2026-12-28-write-together/task-10.md)、[11](2026-12-28-write-together/task-11.md)。外壳的部分在第三份计划 |
| 14 出错时怎么办 | [6](2026-12-28-write-together/task-06.md)、[7](2026-12-28-write-together/task-07.md)、[9](2026-12-28-write-together/task-09.md)、[10](2026-12-28-write-together/task-10.md)、[11](2026-12-28-write-together/task-11.md)、[12](2026-12-28-write-together/task-12.md)、[14](2026-12-28-write-together/task-14.md)、[18](2026-12-28-write-together/task-18.md)。自动重启服务、从备份恢复在第三份计划 |
| 15.1 自动测试 | 每个任务都先写测试，[19](2026-12-28-write-together/task-19.md) 加上三种系统的自动检查 |

## 验收对照

| # | 设计文档 15.2 的验收内容 | 由谁核对 |
|---|---|---|
| 1、2 | 导入三份剧本；导出再导入 | [2](2026-12-28-write-together/task-02.md)、[3](2026-12-28-write-together/task-03.md) 的自动测试，再用本机的真实剧本核对 |
| 3、4 | 两人各写 200 字；一人改景别、一人改时长 | [9](2026-12-28-write-together/task-09.md)、[14](2026-12-28-write-together/task-14.md) 的自动测试 |
| 5、6 | 拖动时别人打字，撤销后别人的字还在；别人正在写的镜动不了 | [4](2026-12-28-write-together/task-04.md)、[15](2026-12-28-write-together/task-15.md)、[16](2026-12-28-write-together/task-16.md) 的自动测试 |
| 7 | 断网 60 秒 | [14](2026-12-28-write-together/task-14.md) 的自动测试断得比较短，60 秒的写计划时跑过 |
| 8 | 强制结束主机 | [9](2026-12-28-write-together/task-09.md)、[14](2026-12-28-write-together/task-14.md) 的自动测试。自动重启在第三份计划 |
| 9 | 只读身份绕过页面 | [9](2026-12-28-write-together/task-09.md) 的自动测试 |
| 14 | 300 镜的剧本 | [19](2026-12-28-write-together/task-19.md) 的自动测试 |
| 13 | 中文输入法 | [14](2026-12-28-write-together/task-14.md) 用程序模拟。真人打字要在 Mac 和 Windows 上各做一次 |
| 10、11 | 批准；恢复旧版本 | 第二份计划 |
| 12、15 | 从备份恢复；安装包 | 第三份计划 |

## 要用户配合的事

1. **试中文输入法。** 做完第 16 个任务后，用 Mac 自带拼音在剧本视图和分镜表各写 200 字，同时另一个窗口在别处编辑。
2. **安排一台 Windows 电脑。** 用微软拼音做同样的事，不用等安装包，浏览器打开就能试。
3. **建一个私有的 GitHub 仓库。** 第 19 个任务写好的自动检查要推上去才会运行。创建和推送之前先问用户，并提醒：设计文档 15.2 里有三个真实的角色名。
