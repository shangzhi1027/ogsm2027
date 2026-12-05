# OGSM-T 战略解码与执行协同平台

基于 TypeScript Monorepo 架构构建的 OGSM-T 战役解码、执行评价与战役上下文协同网站系统。

## 目录结构

```text
.
├── packages/
│   └── domain/                 # @ogsmt/domain：前后端共享的纯 TS 领域层（类型、四次决定质检、树索引、定稿 Diff、执行与反馈、上下文汇总、导出与单元测试）
├── apps/
│   ├── web/                    # @ogsmt/web：React 19 + TypeScript + Vite + Zustand + React Router 前端应用
│   └── api/                    # @ogsmt/api：Node HTTP + 内置 SQLite（附 PostgreSQL DDL）、用户认证、乐观锁与审计日志服务
├── 战役解码台-OGSM-T.html       # 历史单文件原型参考基线（只读保留）
└── 输出/                       # 早期需求文档参考
```

## 常用命令

```bash
# 安装依赖
pnpm install

# 同时启动后端 API (http://localhost:3001) 与前端网站 (http://localhost:5173)
pnpm dev:all

# 单独启动前端 / 后端
pnpm dev
pnpm dev:api

# 全仓类型检查 / 测试 / 生产构建
pnpm typecheck
pnpm test
pnpm build
```

### 本地演示账号

本地开发时，在启动 API 的环境中设置自选的 `OGSMT_DEMO_PASSWORD`，并使用新建的演示数据库。应用用该值初始化以下账号的密码。已有账号的密码由数据库管理。开启前端演示模式后，可在登录页快捷填写账号。

- `admin@ogsmt.local`（主帅 · 陈然，Admin）
- `bp@ogsmt.local`（战略 BP · 林静）
- `owner@ogsmt.local`（负责人 · 王磊）
- 也支持页面内自助注册新成员，或一键切换“本地离线模式”。

> 注：后端默认使用 Node v24 内置 `node:sqlite` 持久化到 `data/ogsmt.sqlite`（零配置开箱即用）；生产环境可参考 `apps/api/db/postgres-schema.sql` 切换 PostgreSQL。

## 分阶段演进

- **Phase 1（已完成）**：Monorepo 搭建、共享领域层 + 单测、React 模块化 1:1 迁移（三视角共享骨架、全部 6 个解码视图、按人负载视图、执行与评价、战役上下文、URL 深链同步、单场/全库备份与追加导入）。
- **Phase 2（已完成）**：`apps/api` 服务端持久化（SQLite + Postgres DDL）、账号注册/登录与 HttpOnly Session、多人并发乐观锁（`409 REVISION_CONFLICT` + 一键拉取最新）、服务端追加审计日志抽屉、全仓人员名录联动。
- **Phase 3（规划中）**：多 M 结构化指标、执行周期时间序列趋势曲线、角色化任务索引、跨战役支撑依赖、原生 AI 副驾。
