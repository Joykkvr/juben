# 技术栈规范（TECH_STACK）

> 团队/个人长期统一的企业级技术栈标准。每个新项目照此起手，不再重新选型。
> 语言主线：**全栈 TypeScript**。一门语言打通前后端，协作成本最低、AI 辅助最准。
>
> 最后更新：2026-07-01

---

## 一、总览（一句话）

**前端 Next.js + React，后端 NestJS + Prisma + MySQL，配 Redis / Docker / GitHub Actions；高并发瓶颈处用 Go 补写单独服务；AI 能力用 Claude API + Vercel AI SDK。**

---

## 二、技术选型清单（含版本基线）

版本为「不低于」的基线，新项目起手时取当时的最新稳定版（LTS 优先）。

### 前端

| 层 | 选型 | 版本基线 | 为什么选它 |
|---|---|---|---|
| 框架 | **Next.js (App Router)** | ≥ 15 | 企业前端事实标准，前后端一体、内置 API 路由、部署便捷、招聘最易 |
| UI 库 | **React** | ≥ 19 | 生态最全、组件资源最多 |
| 语言 | **TypeScript** | ≥ 5.4 | 强类型是企业协作/重构/AI 辅助的基础 |
| 样式 | **Tailwind CSS** | ≥ 3.4 | 原子化 CSS，开发快、可控、不臃肿 |
| 组件 | **shadcn/ui** | 最新 | 代码即组件、可完全定制，不锁死在某个 UI 库 |
| 服务端数据 | **TanStack Query** | ≥ 5 | 请求缓存/重试/失效管理，取代手写 loading 状态 |
| 客户端状态 | **Zustand** | ≥ 4 | 轻量全局状态，够用不过度设计 |
| 表单校验 | **React Hook Form + Zod** | 最新 | 高性能表单 + 运行时类型校验（前后端共用 schema） |

### 后端

| 层 | 选型 | 版本基线 | 为什么选它 |
|---|---|---|---|
| 运行时 | **Node.js** | ≥ 20 LTS | 与前端同语言，生态成熟 |
| 框架 | **NestJS** | ≥ 10 | 企业级结构（模块化 / 依赖注入 / 分层），团队规范统一 |
| API 风格 | **REST 为主**，复杂场景 **GraphQL** | — | 多数企业系统 REST 足够；聚合查询多时再上 GraphQL |
| ORM | **Prisma** | ≥ 5 | 类型安全、迁移工具完善，配 TS 极顺 |
| 校验 | **Zod / class-validator** | 最新 | 入参校验，杜绝脏数据进库 |
| 认证 | **JWT + Passport**（或云厂商托管认证） | 最新 | 无状态鉴权，横向扩展友好 |

> **性能补充**：遇到高并发 / 高性能场景（如抢票、实时撮合），单独用 **Go**（≥ 1.22）写该服务，主力后端仍是 NestJS。不要为局部性能把整个后端换语言。

### 数据与基础设施

| 层 | 选型 | 版本基线 | 为什么选它 |
|---|---|---|---|
| 主数据库 | **MySQL** | ≥ 8.0 | 存量最大、生态成熟、运维人才多；字符集统一用 `utf8mb4`（支持 emoji/完整中文） |
| 缓存/队列 | **Redis** | ≥ 7 | 缓存、会话、限流、简单队列 |
| 容器 | **Docker** | 最新 | 环境一致，本地=生产 |
| 编排 | **Kubernetes** | 规模上来后引入 | 初期先 Docker / docker-compose，量级上来再上 K8s |
| CI/CD | **GitHub Actions** | — | 自动化测试 + 构建 + 部署 |
| 云平台 | **阿里云**（国内）/ **AWS**（出海） | — | 按目标市场选，不混用 |

### AI 能力

| 层 | 选型 | 为什么选它 |
|---|---|---|
| 模型 | **Claude API**（默认最新最强模型） | 代码/推理能力强，企业可用 |
| 接入 SDK | **Vercel AI SDK** | 与 Next.js 无缝，流式输出、多模型切换方便 |

### 工程规范工具

| 用途 | 选型 |
|---|---|
| 包管理 | **pnpm**（≥ 9，节省磁盘、Monorepo 友好） |
| 代码规范 | **ESLint + Prettier** |
| Git 钩子 | **Husky + lint-staged**（提交前自动检查） |
| 提交规范 | **Conventional Commits** |
| 测试 | **Vitest**（单元）+ **Playwright**（E2E） |
| Monorepo（多包时） | **Turborepo** |

---

## 三、目录结构约定

### 3.1 单体全栈项目（Next.js 一体，中小项目首选）

```
my-app/
├─ src/
│  ├─ app/                  # Next.js App Router（页面 + API 路由）
│  │  ├─ (routes)/          # 页面路由分组
│  │  └─ api/               # 后端 API 路由
│  ├─ components/           # 可复用 UI 组件
│  │  ├─ ui/                # shadcn/ui 基础组件
│  │  └─ features/          # 业务组件
│  ├─ lib/                  # 工具函数、客户端封装（db、http、ai 等）
│  ├─ hooks/                # 自定义 React hooks
│  ├─ stores/               # Zustand 状态
│  ├─ types/                # 全局 TS 类型
│  └─ styles/               # 全局样式
├─ prisma/
│  ├─ schema.prisma         # 数据模型
│  └─ migrations/           # 迁移记录（提交进 Git）
├─ public/                  # 静态资源
├─ tests/                   # 测试
├─ .env.example             # 环境变量模板（真实 .env 不提交）
├─ docker-compose.yml       # 本地依赖（MySQL/Redis）
└─ TECH_STACK.md            # 本规范
```

### 3.2 前后端分离 / 大型项目（Monorepo）

```
my-platform/
├─ apps/
│  ├─ web/                  # 前端 Next.js
│  ├─ api/                  # 后端 NestJS
│  └─ worker/               # 可选：Go 高性能服务 / 后台任务
├─ packages/
│  ├─ ui/                   # 共享组件库
│  ├─ types/                # 前后端共享类型 & Zod schema
│  ├─ config/               # 共享 ESLint/TS/Tailwind 配置
│  └─ db/                   # Prisma schema & client
├─ docker-compose.yml
├─ turbo.json               # Turborepo 配置
├─ pnpm-workspace.yaml
└─ TECH_STACK.md
```

### NestJS 内部分层（apps/api/src/）

```
src/
├─ modules/                 # 按业务领域拆模块
│  └─ user/
│     ├─ user.controller.ts # 接口层：接收请求
│     ├─ user.service.ts    # 业务层：核心逻辑
│     ├─ user.module.ts     # 模块声明
│     └─ dto/               # 入参/出参定义（含校验）
├─ common/                  # 守卫、拦截器、过滤器、装饰器
├─ config/                  # 配置读取
├─ prisma/                  # Prisma service 封装
└─ main.ts                  # 入口
```

---

## 四、关键约定（团队红线）

1. **语言**：一律 TypeScript，禁止新增纯 JS 业务文件。
2. **类型来源唯一**：数据库类型由 Prisma 生成；接口入参/出参用 Zod，前后端共享同一 schema，杜绝两边各写一份。
3. **数据库**：MySQL 字符集统一 `utf8mb4` / `utf8mb4_unicode_ci`；所有表结构变更走 **Prisma migrate**，迁移文件提交进 Git，禁止手改线上库。
4. **环境变量**：只提交 `.env.example`，真实密钥不进仓库；生产密钥走云厂商密钥管理。
5. **提交前检查**：Husky + lint-staged 跑 ESLint/Prettier/类型检查，不过不许提交。
6. **API 契约优先**：接口先定义 DTO/schema 再实现。
7. **性能优化按需**：默认 NestJS；确有高并发瓶颈再引入 Go/Redis 队列，不提前过度设计。
8. **AI 模型**：默认调用当前最新最强的 Claude 模型，密钥服务端持有，绝不下发到前端。

---

## 五、新项目起手步骤（Checklist）

- [ ] 选形态：中小项目用 §3.1 单体，多端/大型用 §3.2 Monorepo
- [ ] `pnpm create next-app`（或 `nest new`）初始化
- [ ] 接入 Tailwind + shadcn/ui
- [ ] `prisma init --datasource-provider mysql`，写 schema，`migrate dev`
- [ ] 配 `.env.example`、`docker-compose.yml`（MySQL + Redis）
- [ ] 配 ESLint / Prettier / Husky / lint-staged
- [ ] 配 GitHub Actions（lint + test + build）
- [ ] 把本 `TECH_STACK.md` 复制进新项目根目录

---

## 六、为什么整套值得长期固定

1. **一门语言（TS）打通前后端** —— 学习曲线平缓、团队心智统一、AI 辅助最准。
2. **每一项都是招聘市场主流** —— 组队、招人、外包都好找。
3. **能从个人小项目一路扩到大团队** —— 中途不用换栈。
4. **生态与训练语料最丰富** —— Claude / Copilot 写这些技术最准最快。

> 数据库为何是 MySQL：存量最大、运维人才最多、便宜主机普遍支持，常规企业业务完全够用。若未来某项目重度依赖 JSONB / 复杂分析 / 地理数据，可单独评估 PostgreSQL，但默认主线为 MySQL 以保持统一。
