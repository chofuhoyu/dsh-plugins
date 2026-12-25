# 开发环境迁移：dsh-bark 拆分、仓库改名与域名切换

> 本文记录之前从 `dsh-bark` 拆分并改名为 `dsh-relay-server` 时的迁移。中继服务现在位于本仓库的
> `services/dsh-relay-server/`，文中独立的 `dsh-relay-server` 仓库和检出路径仅作历史参考；当前
> 开发与构建方式见 [`services/dsh-relay-server/README.md`](../services/dsh-relay-server/README.md)。

这份文档面向持有本 monorepo 和关联项目检出、还安装了旧版 DSH 插件的其他开发机；不是给普通用户的迁移指南，普通用户按插件页和管理后台的新手流程重新安装、配对即可。所有改动都是 breaking change，**配置、凭据、登录态、会话链接都不自动迁移**。

## 名字对照

| 旧 | 新 |
| --- | --- |
| `plugins/dsh-bark` 市场包（通知 + 中继混在一起） | `plugins/dsh-notify` 通知中心 bundle，内含 `dsh-notify/bark` 渠道组件；中继移到 `plugins/dsh-relay` |
| `chofuhoyu/dsh-bark-relay` 仓库 | `chofuhoyu/dsh-relay-server`（服务端仓库，生产镜像为 `ccr.ccs.tencentyun.com/ryohai/dsh-relay-server`） |
| `stacks/bark-relay/` 部署 stack、服务名 `bark-relay` | `stacks/dsh-relay-server/`、服务名 `dsh-relay-server` |
| `https://bark.ryohai.fun` | `https://dsh.ryohai.fun` |
| `/relay/<base64url 令牌>`，43 位 | `/s/<Crockford Base32 令牌>`，26 位 |
| 实例 ID `inst_<UUID>` | 26 位 ULID，无前缀、无连字符 |
| 通知和中继的 row ids `bark`（合在一起） | `notify`（Hub）、`notify-bark`（Bark 渠道组件）、`relay`（中继），三个独立 row |
| `BARK_DEVICE_KEY` | `DSH_NOTIFY_BARK_DEVICE_KEY` |
| `BARK_RELAY_<slot>_PRIVATE_KEY` / `_INSTANCE_ID` | `DSH_RELAY_<slot>_PRIVATE_KEY` / `_INSTANCE_ID` |
| 一次性连接密钥 `dshk_…` | `dsh_relay_…` |
| 数据卷 `server_bark_relay_data` | `server_dsh_relay_data`（新卷；旧卷保留不删） |

旧的 GitHub 仓库 URL 会由 GitHub 自动重定向，但请把每台开发机的远端改成新名字。DSH 插件市场索引要等包含这次拆分的 `main` 推送并刷新后才列出新包；旧 `dsh-bark` 条目会被移除。

## 1. 更新 Git 检出

以下命令按 Windows PowerShell 写；Linux/macOS 把 `D:\code` 换成自己的检出根目录即可。先确保没有未提交改动，并在改名之前处理完指向旧仓库的临时 worktree；worktree 里的改动分支要保留就先提交。

### `dsh-relay-server`（原 `dsh-bark-relay`）

本地目录名也建议改掉：

```powershell
# 在 D:\code\dsh-bark-relay 没有未提交改动时
Rename-Item D:\code\dsh-bark-relay D:\code\dsh-relay-server
cd D:\code\dsh-relay-server
git remote set-url origin git@github.com:chofuhoyu/dsh-relay-server.git
git fetch origin
git switch main
git merge --ff-only origin/main
```

如果还有自己保留的旧任务 worktree，改目录后 Git 记录的绝对路径会过期，需要修复（把 `<path>` 换成 `D:\code\dsh-relay-server\.agents\worktrees\<branch>`）：

```powershell
git -C D:\code\dsh-relay-server worktree repair <path1> <path2>
```

修复后在各个 worktree 里把 origin 也改到新 URL：

```powershell
git -C <path> remote set-url origin git@github.com:chofuhoyu/dsh-relay-server.git
git -C <path> fetch origin
```

习惯继续使用旧目录名的电脑只改 remote 也能用（GitHub 会重定向），但文档、新建 worktree 和镜像构建路径都会使用 `D:\code\dsh-relay-server`。

### `chofuhoyu/server`

部署仓库本身不改名，但 `main` 里的 stack 目录已经变成 `stacks/dsh-relay-server/`，旧的 `stacks/bark-relay/` 被删除：

```powershell
git -C D:\code\server fetch origin
git -C D:\code\server switch main
git -C D:\code\server merge --ff-only origin/main
```

## 2. 更新本机 DSH 插件

每台运行 DSH 的机器的每个使用这些插件的 profile 都要做一次：

1. 在插件页移除旧的 `dsh-bark`（如果之前是手动挂载，也移除指向旧 `plugins/dsh-bark` 的本地行）。它不会再随新 `main` 存在。
2. 刷新 Discover 索引（`https://raw.githubusercontent.com/chofuhoyu/dsh-plugins/main/index.json`，以包含本次迁移提交的 `main` 为准），安装 **Notifications**（包名 `dsh-notify`）和 **DSH Relay**（包名 `dsh-relay`）。本地开发也可以用插件页的本地目录安装：
   - `D:\code\dsh-plugins\plugins\dsh-notify`
   - `D:\code\dsh-plugins\plugins\dsh-relay`
3. `dsh-notify` 的插件详情里应能看到两个组件 row：`notify`（通知中心）和 `notify-bark`（Bark 渠道）。只想要通知中心时可在那里关闭 Bark 组件；`dsh-relay` 不需要通知插件，单独安装即可工作。
4. 打开「设置 → 通知」，重新填写 Bark 推送密钥、模板和渠道设置，并在事件路由表里按需勾选 Bark 对六类事件的路由；旧的 Bark row 配置不会读取。
5. 打开「设置 → DSH 中继」，中继地址填 `https://dsh.ryohai.fun`，用新管理后台生成的连接密钥重新「配对并连接」。旧的 `BARK_RELAY_*` 凭据不会被读取；配对会写入新的 `DSH_RELAY_<slot>_*` 凭据。实例 ID 现在是纯 ULID。
6. 如果以前在环境变量或脚本里设置了 `BARK_DEVICE_KEY` 或 `BARK_RELAY_*`，改名为 `DSH_NOTIFY_BARK_DEVICE_KEY`，并在重新配对后按需更新中继相关脚本。`dsh_relay_` 开头的新连接密钥只能在服务器后台生成；旧 `dshk_` 密钥已无意义。
7. 可选：若安装了 `dsh-auto-review-feedback`，无需改配置；通知中心（审查文案）和中继（审批快照/批注）各自把它当作可选 Host 服务读取。

这些设置都在当前 profile 的 DSH 配置与凭据库里，不在 Git 仓库里；不要把凭据写进 patch 或提交。

## 3. 中继服务与生产环境

### 域名和 TLS

`dsh.ryohai.fun` 要与原 `bark.ryohai.fun` 一样解析到 tencent 服务器的公网地址（A/AAAA 记录），并保持 80 端口可访问以便 Traefik 申请证书。部署仓库里的 Traefik router/service 标签已经改为 `dsh-relay-server` 和新域名；`deploy.ps1` 会移除旧路由容器。旧 `bark.ryohai.fun` 不再提供任何会话链接或跳转。应用内访问日志会把 `/s/<token>` 和旧 `/relay/<token>` 脱敏为 `<redacted>`，但仍要检查其他反向代理日志配置。

### 部署与首次初始化

在能访问 tencent 的部署机、`D:\code\server` 干净且已 `merge --ff-only origin/main` 后运行 `.\deploy.ps1`。它会拉取 `stacks/dsh-relay-server/compose.yaml` 中固定到中继仓库已合并提交的镜像。新 stack 使用的是**新卷** `server_dsh_relay_data`，所以数据库从空开始；旧卷 `server_bark_relay_data` 不会挂载，也不会被删除。

部署后的一次性初始化（只执行一次，初始化码只显示一次）：

```bash
cd /home/ubuntu/server
docker compose exec dsh-relay-server npm run cli -- bootstrap
```

打开 `https://dsh.ryohai.fun/`，输入初始化码，为 `chofu` 创建**新域名下**的通行密钥。原来的 passkey 绑定在 `bark.ryohai.fun` 的 WebAuthn RP ID 上，不能在新域名使用；登录 Cookie 也全部作废。之后在管理后台「连接密钥」生成新的 `dsh_relay_…` 连接密钥并重新配对每台 DSH。旧实例、旧链接、旧登录会话和旧缓存在新库里都不存在。

检查状态：

```bash
cd /home/ubuntu/server
docker compose ps dsh-relay-server
docker compose logs --tail=100 dsh-relay-server
curl -fsS https://dsh.ryohai.fun/healthz
```

### 回滚

三个仓库的改动都按步骤提交：`dsh-plugins` 有添加 `dsh-relay`、拆出通知中心并退役 `dsh-bark` 的提交；`dsh-relay-server` 有身份/链接/日志和界面文档提交；`chofuhoyu/server` 有切换 stack 的提交。回滚生产时先 `git revert` 部署仓库的切换提交并由具备服务器权限的人在 `D:\code\server` 运行 `.\deploy.ps1`，再按需要回滚中继镜像版本；新数据卷与旧数据卷是分开的，回滚不会自动还原旧卷里的数据。不要删除或重建仍然需要的卷。

## 4. 本地开发命令

改完后本地检查应与 CI 等价：

```powershell
node D:\code\dsh-plugins\plugins\dsh-notify\scripts\smoke.mjs
node D:\code\dsh-plugins\plugins\dsh-notify\scripts\check-client.mjs
node D:\code\dsh-plugins\plugins\dsh-relay\scripts\relay-smoke.mjs
node D:\code\dsh-plugins\plugins\dsh-relay\scripts\check-client.mjs

cd D:\code\dsh-relay-server
npm ci
npm test
npm run test:ui
npm run test:admin-ui
```

中继默认公开地址取自新仓库的 `src/db.js` / `src/hub.js` / `src/cli.js` 和本插件 `plugins/dsh-relay/host/config.js`，均为 `https://dsh.ryohai.fun`；本地调试仍可通过配对页覆盖成其他地址。
