# dsh-plugins

这是一个[插件市场索引](https://github.com/deepseek-ai/deepseek-harness/blob/master/.agents/notes/implemented/feature/2026-10-02-plugin-market-index-format.md)，
同时也是这些插件和中继服务的源码 monorepo：市场索引、索引源列表、维护脚本、参与开发的插件源码
和 `services/dsh-relay-server` 中继服务都在本仓库。

`index.json` 由 DeepSeek Harness 的参考生成器从 [`plugins.txt`](plugins.txt) 生成。`plugins.txt` 只列
本仓库的 HTTPS URL，以及只从 npm registry 安装的包名；生成器扫描本仓库的 `plugins/<name>`，
索引中的每个 Git 插件都来自本仓库，并带有 `path: "plugins/<name>"`。市场安装的是每个插件包，
不是这个仓库。只由 npm 提供的条目（例如 `dsh-volcengine-plugin`）不放在 `plugins/` 下。

## 使用索引

在 **Plugins → Discover → Add index source** 中填入下面的 URL：

```text
https://raw.githubusercontent.com/chofuhoyu/dsh-plugins/main/index.json
```

索引按生成器实际读到的版本和提交，列出 [`plugins.txt`](plugins.txt) 中的包。在 Discover
中安装列出的版本仍走普通的插件对话框，所以兼容性检查、构建脚本审批和信任提示照常生效。

此前从各插件独立仓库安装的 Git 版本，其来源仓库和 `path` 都与新索引不同，DSH 不会把它视为
同源的原地更新。更新到本 monorepo 后，在每台设备的每个 profile 中先从插件页移除旧插件，再从
Discover 安装新版本；从 npm 安装的插件不需要处理。旧插件仓库保留作历史归档，不删除。

## 目录结构

```text
dsh-plugins/
├── index.json                  生成的市场索引
├── plugins.txt                 每行一个 npm 包名或本仓库的 HTTPS URL
├── scripts/
│   ├── build-index.sh          重新生成 index.json
│   └── check-repo.sh           重新生成索引前的检查
├── plugins/
│   ├── dsh-always-auto/        插件源码
│   ├── dsh-auto-review-feedback/
│   ├── dsh-keep-awake/         macOS 合盖防休眠开关
│   ├── dsh-notify/             通知中心（含 Bark 与本地通知渠道组件）
│   ├── dsh-relay/              DSH 中继连接插件
│   ├── dsh-worktree-row-icon/  会话行工作树图标
│   └── dsh-model-shift/
├── services/
│   └── dsh-relay-server/       独立部署的中继服务
└── AGENTS.md                   开发与发布规则
```

每个 `plugins/<name>` 是一个独立的 npm 包，保留自己的 `package.json`、`package-lock.json` 和
npm 开发方式。本仓库不引入 npm/pnpm workspace。插件目录随仓库一起检出。

`services/dsh-relay-server` 同样是独立的 npm 包，保留自己的 `package.json`、
`package-lock.json`、测试、预览和 Dockerfile。它不是市场插件，不进入 `index.json`；生产镜像以
该目录为构建上下文，只包含服务自身的运行时文件。它的生产运行时不依赖 `plugins/` 或仓库根目录
的运行时代码；开发预览只共享 `scripts/preview/control/` 的控制页前端。

## 开发

```sh
git clone git@github.com:chofuhoyu/dsh-plugins.git
cd dsh-plugins
```

在 `plugins/<name>` 里修改代码，运行该插件自己的检查，然后在本仓库提交：

```sh
node plugins/dsh-notify/scripts/check-client.mjs
node plugins/dsh-notify/scripts/check-client-local.mjs
node plugins/dsh-notify/scripts/smoke.mjs
node plugins/dsh-notify/scripts/smoke-local.mjs
node plugins/dsh-relay/scripts/check-client.mjs
node plugins/dsh-relay/scripts/relay-smoke.mjs

git add plugins/dsh-notify plugins/dsh-relay
git diff --staged
git commit -m "[fix] ..."
```

中继服务在自己的目录中开发和检查：

```sh
cd services/dsh-relay-server
npm ci
npm test
npm run preview:check
```

提交后停下；只有用户明确要求推送时才继续。用户明确要求推送时，先推送代码；只有本次改动了
插件包、`plugins.txt` 或插件版本时，才再生成并提交索引：

```sh
git push
./scripts/check-repo.sh
DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh
git add index.json
git commit -m "[index] Refresh the market index"
git push
```

生成器读取远端默认分支，所以必须在推送包含插件代码的 `main` 之后再生成索引。

## 预览

每个插件的分支专属预览由隔离的 mock DSH 提供。共享 runner、控制页前端和只在预览 profile 安装的
`dsh-preview-kit` 位于 `scripts/preview/`；控制页前端在 `scripts/preview/control/`，中继预览也
使用同一套前端。场景在插件目录里：

```text
plugins/<name>/preview/scenarios/<id>/
  scenario.json       # 标题、说明、预期、步骤、可选 DSH patch
  scenario.mjs        # prepare（runner 内）和/或 apply（DSH 内）入口
  fixtures/           # 可提交的假数据
```

启动一个场景：

```sh
npm run preview -- dsh-notify --scenario approval-notify
```

需要在一个隔离 DSH 中联合验收多个插件时，用 `--with <plugin>` 重复追加同 worktree 的插件；
runner 会把它们一起安装并构建到同一个隔离 profile，控制页仍复用同一套场景库：

```sh
npm run preview -- dsh-auto-review-feedback --scenario migration-0-4-unified \
  --with dsh-always-auto --with dsh-model-shift --with dsh-notify --with dsh-relay
```

命令会打印控制页 URL，例如
`http://127.0.0.1:<port>/__preview?scenario=approval-notify`。控制页是单列布局：上方是当前预览、
打开 DSH、重启与关闭操作，下方是当前分支的场景库；不带 `--scenario` 时只启动控制页。场景只有
显式指定或从控制页点选后才会加载；旧场景留在库里，不会被自动激活。

在控制页上切换场景会就地更新，不刷新整个页面，也不重置滚动位置；`?scenario=<id>` 仍然是可直接
打开并激活的场景链接。场景的标题、说明、预期、步骤和 `patch` 标注为来自当前分支的
`scenario.json`，插件名与版本标注为来自 `package.json`；场景详情默认折叠，只有当前场景自动展开。

控制页的 HTML、样式、浏览器端无刷新切换与 `/__preview` 的 GET/POST 控制端点处理只有一份实现，
位于 `scripts/preview/control/`。插件的 preview runner 与中继服务的 preview 网关各自只提供
controller 和视图适配；修改控制页行为会同时作用于两套预览，不得在其中一边复制或分叉控制页。
中继预览从 `services/dsh-relay-server/preview/` 引用共享前端，因此只在 monorepo 检出里运行，
不进入服务生产镜像。

场景入口：

- `prepare(context)` 在 DSH 启动前由 runner 调用，context 提供 `pluginDir`、`runtimeDir`、
  `dshHome`、`readFixture`、`writeJson` 等；适合写插件数据文件。
- `apply(preview)` 在隔离 DSH 内由 `dsh-preview-kit` 调用，适合触发 DSH 事件或注册本地假渠道；
  preview API 提供 `waitFor`、`waterfall`、`emit`、`readFixture`、`cleanup` 和 `ctx`。
- 场景 manifest 的 `patch` 数组会成为本次运行的 DSH `--patch` 覆盖层，用来设置预览专用配置。

每个预览的 mock DSH 都由 `dsh-preview-kit` 预置为可直接操作的状态：不会自动弹出 API Key
或登录引导，当前版本的预览版说明已标为已读；默认工作区位于本次隔离运行的
`<运行目录>/deepseek-harness/default-workspace`，不会使用用户 Documents 下的真实默认工作区。
runner 在本次运行的 `patch.json` 中生成 `workspace-controller.documentsDirectory` 覆盖，把它指向
本次的短临时目录，再追加场景自己的 `patch` 条目；场景仍可通过 `--patch` 明确覆盖该默认值。
启动时还会写入三条已完成的示例会话，侧栏可直接打开查看；这些只是静态会话记录，不调用模型。
需要专门验证首次引导的场景，可在 `patch` 中覆盖
`ui-settings-models.credentialOnboarding` 或 `ui-settings-general.welcomeNoticeVersion`。

每次预览的运行目录是系统临时目录下的两个固定 12 位十六进制哈希：
`<tmp>/dsh-<checkout+分支哈希>/<插件+场景哈希>`（Windows 下即
`%TEMP%\dsh-<hash>\<hash>`）。同一 checkout/分支与同一插件/场景保持稳定；不同 worktree、分支、
插件或场景使用不同目录，目录中不会出现原始长分支名或完整场景名。它不写入 checkout，也不进入
Git 或插件发布包；旧工作树里的 `.preview/` 只是历史残留，不再由 runner 使用。确认该工作树已无
预览进程后，可用支持长路径的 Node 文件操作删除确切的 `.preview` 目录，再走普通的
`git worktree remove`，不要使用 `--force`。正常停止、切换场景或下一次启动时，runner 会先校验
目标严格位于本次预览的临时根目录内，再用 Node 的长路径能力清理本次运行目录，因此即使临时目录下
的会话日志超过 Windows 260 字符，也不会阻塞普通的 `git worktree remove`。

预览 kit 还在侧栏每条会话行的操作区放了一个铃铛按钮（hover 或键盘聚焦会话行可见）。点击后
Host 会用该会话的 id 触发真实的 `dsh-notify` 本地通知：DSH Web / 浏览器 profile 走 Web
Notifications（首次点击会请求浏览器通知权限），Windows Desktop 走 DSH Notify 原生 toast，
点通知应切回对应会话。`dsh-notify` 的 `session-notify-click` 场景启用了这条本地路由；只有用户
主动点击铃铛按钮才会发送本机通知，不会发 Bark、中继或远程通知。

插件的 `files`
不包含 `preview/`，`scripts/preview/` 也不在市场索引里。提交前运行：

```sh
npm run preview:check
npm run preview:test
```

预览使用的 DSH 二进制按 `DSH_BIN` → 已安装的 DSH Desktop 自带 CLI（macOS、Windows）→ `dsh`
的顺序解析；Windows 下会自动发现并调用桌面安装里的 `.cmd` 入口。需要专门验证 DSH 源码改动时，
先在 `deepseek-harness` checkout 完成构建并准备可执行的 CLI 入口，再用 `DSH_BIN` 指向它
（Windows 可使用包装 `.cmd`）。普通插件预览默认使用本机安装的 DSH Desktop，不需要依赖 DSH 源码。

完整的交付规则见 [`AGENTS.md`](AGENTS.md)。

中继服务有独立的预览流程，在 `services/dsh-relay-server` 中运行：

```sh
npm run preview -- --scenario pending-review
```

它使用自己的 fake DSH 和隔离数据库，控制页与插件预览共享 `scripts/preview/control/` 的同一套
前端，规则见 [`services/dsh-relay-server/AGENTS.md`](services/dsh-relay-server/AGENTS.md)。根目录的
`npm run preview` 只用于插件，不接受中继服务。

## 发布插件

用户明确要求发布时，每完成一个功能并合并到 `main` 就发一版。版本号默认只把最后一位 `z`
加一；只有用户明确要求时才升 `y`（并把 `z` 归零），`x` 同理。

功能分支不修改版本号。版本号和独立于功能提交的 release commit 由交付脚本根据当前本地
`main` 的版本生成，所以并行 ship 不会给同一个版本号各写一次；一个 release commit 可以同时
发布多个插件。脚本在任务 worktree 中断言任务分支包含当前 `main`（保留 `git merge main`
产生的 merge 提交，不 rebase），在已经通过检查的任务分支顶端生成只改动发布文件的提交，
然后把 `main` 快进到它并从主检出推送；`main` 推送成功后，脚本再为每个本次发布的插件创建
并推送 `<package-name>@<version>` tag，tag 指向这个 release commit。

1. 在任务 worktree 里把当前 `main` 合进任务分支，并在任务 worktree 完成本任务的检查。
2. 调用交付脚本。发布单个插件时，有 `CHANGELOG.md` 的插件用 `--note`（可重复）或
   `--notes-file` 提供变更说明：

   ```sh
   node scripts/release-plugin.mjs <插件目录名> --note "Add ..."
   ```

   一次发布多个插件时，把所有插件目录放在同一次调用中，生成一个共同的 release commit：

   ```sh
   node scripts/release-plugin.mjs dsh-always-auto dsh-model-shift \
     --part minor --notes-dir <说明目录>
   ```

   多插件模式要求 `<说明目录>/<插件目录名>.md` 对每个所列插件都存在且内容非空，不能用
   `--note` 或 `--notes-file`；`--part` 应用于本次全部插件，`--message` 可作为可选的正文
   开头。脚本一次更新所有所列插件的 `package.json`、存在时的 `package-lock.json` 和
   `CHANGELOG.md`：单插件提交主题保持 `[release] Bump <name> to <version>`；多插件提交主题
   为 `[release] Bump <count> plugins`，正文列出每个插件的旧/新版本和各自说明，CHANGELOG 中
   各自插入对应条目。随后只做一次快进并推送 `main`，并为每个列出的插件创建并推送
   `<package-name>@<version>` tag。默认只升 `z`；只有用户明确要求时才传 `--part minor` 或
   `--part major`。
3. 脚本成功后，在任务 worktree 执行 `git merge --ff-only main` 取回 release commit 和本地
   tag，再运行
   `./scripts/check-repo.sh` 和
   `DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh`。
4. 把重新生成的 `index.json` 单独提交，例如 `[index] Refresh the market index`，再把任务分支
   快进合入 `main` 并推送。

如果脚本提示 `main` 不是任务分支的祖先，先把最新 `main` 合并进任务分支、重跑检查，再调用脚本。
脚本通过一个很短的跨 worktree 锁串行取号和生成提交，不需要也请勿添加覆盖整段交付的互斥锁。
检查或推送失败时按 `/ship` 的规则停下处理，不要手工补版本号。

插件发布使用 `<package-name>@<version>` tag。生成器同时读取远端默认分支和 tag，所以必须在
版本提交和本次发布 tag 都推送之后再生成索引。打 tag 后，插件页会列出所有已打 tag 的历史版本
以及默认分支的当前版本；已打 tag 的版本 `source.commit` 指向 tag 提交，未打 tag 的当前版本
才指向默认分支 HEAD。`index.json` 的 `source.commit` 仍然指向版本提交而不是紧接着的索引提交；
不要手工修改它。tag 只记录启用 tag 之后发布的版本，旧版本只有在补打 tag 后才会进入历史版本列表。

同一个会话里发布多个插件时，把它们放进一次脚本调用，生成一个包含这些插件版本变更的 release
commit，再统一生成一次索引，把 `index.json` 提交并推送。不要对已随先前 release commit 进入
`main`、但尚未取号的插件再次单独调用脚本；它们相对 `main` 已无改动，脚本会拒绝重复取号。

发布脚本和仓库检查脚本的回归测试在根目录运行 `npm run test:release` 和 `npm run test:check`。

## 发布中继服务

中继服务通过生产镜像发布，不发布市场插件、不刷新索引、不升插件版本。修改
`services/dsh-relay-server/` 的运行时源码、生产依赖或 Dockerfile 后，按 `/ship` 流程从已合入
`main` 的提交构建镜像并推送到 TCR，然后在 `dsh-plugins` 任务 worktree 运行：

```sh
node scripts/release-service.mjs dsh-relay-server \
  --source <已合入 main 的完整提交> \
  --server-repo <chofuhoyu/server 主检出>
```

脚本在 `chofuhoyu/server` 仓库公共目录的锁内确认候选源提交就是当前 GitHub `main`，在 server
`main` 生成 `[release] Pin dsh-relay-server to <短提交号>` 提交，推送 GitHub，再把同一提交同步
到 Gitee 生产镜像 `rankrev/server`；Flux 从 Gitee 调和到 `tencent` 的 K3s。日常发布不要手工改
server 部署清单里的镜像 pin；紧急回退按部署仓库迁移文档执行。Gitee 只用于 `tencent` 生产拉取，
不是权威源或备份；K3s 迁移完成前仍按部署仓库的 Compose/迁移流程执行。服务的 `version` 在服务
自己的发布提交中维护，生产镜像仍以提交号标识；服务不创建发布 tag。

## 新增插件

参与本仓库开发的插件直接放在 `plugins/<name>`，作为本仓库的普通目录维护，不新建独立仓库。

1. 创建 `plugins/<name>/`，放 `package.json`、`cordis.patch.yml`、README、图标、locale 和
   测试。`package.json` 必须声明 `dsh.bundle.patch`，有 `name`、`version`，不设
   `"private": true`，并带指向本仓库的 `repository` 和 `directory`。
2. 在根仓库提交这些文件；生成器会自动在 `plugins/*` 中发现这个 bundle 包，不需要修改
   `plugins.txt` 来添加单个插件仓库。
3. 发布时按[发布插件](#发布插件)更新版本并生成索引。

### 仅从 npm 安装的插件

只从 npm registry 安装、不参与本仓库源码开发的插件，直接在 [`plugins.txt`](plugins.txt) 追加
npm 包名并重新生成 `index.json`，不需要 `plugins/<name>` 目录。包必须已发布、不是 private 或
deprecated，并在 `package.json` 声明 `dsh.bundle.patch`。

生成器默认读取 `https://registry.npmjs.org/`；其他 registry 需要用 `--registry <url>` 指定。
当前 [`scripts/build-index.sh`](scripts/build-index.sh) 使用默认 registry；要长期维护另一个
registry 的包，需要让脚本透传该参数。

## 重新生成索引

`index.json` 是生成物，永远不要手工编辑。参考生成器需要一份 DeepSeek Harness 源码 checkout：

```sh
DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh
```

之后提交重新生成的 `index.json`（如果生成器在它旁边写了 `icons/`，也一并提交）。生成器读取
远端默认分支和 tag：已打 tag 的版本按 tag 提交记录 `source.commit` 和 `publishTimestamp`，
不会随默认分支 HEAD 前进而漂移；默认分支 HEAD 只用于尚未打 tag 的当前版本。

生成前运行的 `scripts/check-repo.sh` 只忽略仅改 `index.json` 或 `icons/` 的未推送提交和只整合
已推送 `main` 的 merge 提交；其他未推送提交（源码、版本、文档、脚本等）仍会导致失败。检查
失败时不要通过重置或丢弃未推送源码来绕过。

只有 `plugins/`、`plugins.txt` 或插件版本变化时才需要重新生成索引；只修改
`services/dsh-relay-server`、根文档或脚本时不刷新索引，中继服务通过镜像交付。

生成器读的是远端默认分支和 tag，所以重新生成之前要先推送 `main` 和本次发布的 tag。
`.plugin-market-cache/` 是本地读取缓存，不会发布。

## 脚本

| 脚本 | 用途 |
|---|---|
| `scripts/check-repo.sh` | 生成索引前检查 Git 状态、`plugins.txt`、插件与服务包清单和仓库结构。 |
| `scripts/build-index.sh` | 用 DSH 参考生成器从 `plugins.txt` 重新生成 `index.json`。 |
| `scripts/release-plugin.mjs` | 在任务 worktree 中为一个或多个插件取号，生成共同的独立 release commit、创建并推送对应的 release tag，并快进、推送 `main`。 |
| `scripts/release-service.mjs` | 在 server 仓库锁内校验候选源提交、生成服务 pin 的 `[release]` 提交并同步 GitHub/Gitee。 |
| `scripts/config/merge-config.sh` | 合并 `dsh-cost-meter` 的用户设置和本地 token，输出完整配置。 |

完整的流程、提交约定和插件边界见 [`AGENTS.md`](AGENTS.md)。
