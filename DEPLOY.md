# 战役解码台 · OGSM-T 生产部署指南（v0.3）

## 1. 本地开发

```bash
pnpm install
pnpm dev:all
```

- 前端开发服务：`http://localhost:5173`
- 后端 API 服务：`http://localhost:3001`（默认 SQLite 数据落盘至 `apps/api/data/ogsmt.sqlite`）

---

## 2. 单机生产运行（Node 24+）

```bash
VITE_DEMO_MODE=false pnpm build
NODE_ENV=production OGSMT_STATIC_DIR="$PWD/apps/web/dist" COOKIE_SECURE=false pnpm start
```

打开 `http://localhost:3001` 即可同时访问前端 SPA 与 `/api/*` 接口（零额外反代）。

---

## 3. Docker Compose 一键部署（推荐）

```bash
cp .env.example .env
# 按部署地址设置 CORS_ORIGINS 和 COOKIE_SECURE
docker compose up -d --build
```

- 数据文件持久化在宿主机 `./data/ogsmt.sqlite`（WAL 模式）。
- 容器端口默认只绑定到宿主机回环地址。通过 HTTPS 反代访问时，设置 `COOKIE_SECURE=true`，并向上游传递 `X-Forwarded-Proto`。

第一次部署时，用站点管理员的邮箱、姓名和单独生成的密码初始化空库。通过标准输入提供密码，命令会拒绝覆盖已有账号。以下示例中的密码文件由管理员保管。

```bash
docker compose run --rm -T ogsmt pnpm --filter @ogsmt/api provision:admin \
  --email admin@example.com --name 站点管理员 < /path/to/admin-password
```

### 在 `/ogsm/` 子路径下服务

在构建前将 `.env` 中的 `VITE_BASE_PATH` 设为 `/ogsm/`。在对应域名的 Nginx HTTPS 配置中加入以下规则。`proxy_pass` 末尾的 `/` 会在转发时去掉子路径前缀。

```nginx
location = /ogsm {
    return 308 /ogsm/$is_args$args;
}

location ^~ /ogsm/ {
    proxy_pass http://127.0.0.1:3001/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_cookie_path / /ogsm/;
    proxy_buffering off;
    proxy_read_timeout 90s;
}
```

如果 Nginx 在独立容器中，把上游改为同一 Docker 网络中的应用服务地址。发布后检查 `/ogsm/`、`/ogsm/api/health`、登录和实时同步。

---

## 4. 默认角色与权限（RBAC）

| 角色 | 解码编辑 | 定稿 / 修订 | 删除战役 / 全量替换 | 回收站恢复 | 执行回填 & 上下文 | 成员角色管理 |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `admin`（管理员 / 主帅） | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `bp`（战略 BP） | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `owner`（策略负责人） | ✅ | 仅本人主帅战役 | ❌ | ❌ | ✅ | ❌ |
| `member`（执行成员） | 只读 | ❌ | ❌ | ❌ | ✅ | ❌ |

生产环境默认关闭演示数据与自助注册。前端生产构建默认隐藏演示登录和注册入口。
