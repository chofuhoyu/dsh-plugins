# dsh-plugins

这是一个[插件市场索引](https://github.com/deepseek-ai/deepseek-harness/blob/master/.agents/notes/implemented/feature/2026-10-02-plugin-market-index-format.md)，
同时也是这些插件源码的 monorepo：市场索引、索引源列表、维护脚本和参与开发的插件源码都在本仓库。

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
│   ├── dsh-notify/             通知中心（含 Bark 渠道组件）
│   ├── dsh-notify-local/       本地系统通知渠道
│   ├── dsh-relay/              DSH 中继连接插件
│   └── dsh-model-shift/
└── AGENTS.md                   开发与发布规则
```

每个 `plugins/<name>` 是一个独立的 npm 包，保留自己的 `package.json`、`package-lock.json` 和
npm 开发方式。本仓库不引入 npm/pnpm workspace。插件目录随仓库一起检出。

## 开发

```sh
git clone git@github.com:chofuhoyu/dsh-plugins.git
cd dsh-plugins
```

在 `plugins/<name>` 里修改代码，运行该插件自己的检查，然后在本仓库提交：

```sh
node plugins/dsh-notify/scripts/check-client.mjs
node plugins/dsh-notify/scripts/smoke.mjs
node plugins/dsh-notify-local/scripts/check-client.mjs
node plugins/dsh-notify-local/scripts/smoke.mjs
node plugins/dsh-relay/scripts/check-client.mjs
node plugins/dsh-relay/scripts/relay-smoke.mjs

git add plugins/dsh-notify plugins/dsh-notify-local plugins/dsh-relay
git diff --staged
git commit -m "[fix] ..."
```

提交后停下；只有用户明确要求推送时才继续。用户明确要求推送时，先推送代码，再生成并提交索引：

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

每个插件的分支专属预览由隔离的 mock DSH 提供。共享 runner、控制页和只在预览 profile 安装的
`dsh-preview-kit` 位于 `scripts/preview/`；场景在插件目录里：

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

命令会打印控制页 URL，例如
`http://127.0.0.1:<port>/__preview?scenario=approval-notify`。控制页列出当前分支的场景、
目标 DSH 地址和预览 kit 状态；不带 `--scenario` 时只启动控制页。场景只有显式指定或从控制页
点选后才会加载；旧场景留在库里，不会被自动激活。

场景入口：

- `prepare(context)` 在 DSH 启动前由 runner 调用，context 提供 `pluginDir`、`runtimeDir`、
  `dshHome`、`readFixture`、`writeJson` 等；适合写插件数据文件。
- `apply(preview)` 在隔离 DSH 内由 `dsh-preview-kit` 调用，适合触发 DSH 事件或注册本地假渠道；
  preview API 提供 `waitFor`、`waterfall`、`emit`、`readFixture`、`cleanup` 和 `ctx`。
- 场景 manifest 的 `patch` 数组会成为本次运行的 DSH `--patch` 覆盖层，用来设置预览专用配置。

预览运行时使用 `.preview/<branch>-<hash>/<scenario>`，由 `.gitignore` 排除；插件的 `files`
不包含 `preview/`，`scripts/preview/` 也不在市场索引里。提交前运行：

```sh
npm run preview:check
```

完整的交付规则见 [`AGENTS.md`](AGENTS.md)。

## 发布插件

用户明确要求发布时，每完成一个功能并合并到 `main` 就发一版。版本号默认只把最后一位 `z`
加一；只有用户明确要求时才升 `y`（并把 `z` 归零），`x` 同理。

1. 在 `plugins/<name>/package.json` 修改 `version`；有 `CHANGELOG.md` 的插件同步更新。
2. 提交版本变更，主题用 `[release] Bump <name> to <version>`。
3. 推送 `main`。
4. 运行 `./scripts/check-repo.sh` 和
   `DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh`。
5. 把重新生成的 `index.json` 单独提交，例如 `[index] Refresh the market index`，然后推送 `main`。

本仓库不创建发布 tag；索引按默认分支的当前版本枚举。生成器读远端默认分支，所以推送版本提交
之后再生成索引。`index.json` 的 `source.commit` 通常指向这次的版本提交，而不是紧接着的索引
提交；不要手工修改它。

同一个会话里发布多个插件时，分别提交每个插件的 `[release]` 版本变更，推送 `main` 后统一
生成一次索引，把 `index.json` 提交并推送。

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

之后提交重新生成的 `index.json`（如果生成器在它旁边写了 `icons/`，也一并提交）。本仓库不创建
发布 tag，生成器会把默认分支 HEAD 当作每个包的当前发布提交：任何一次推送后重新生成索引，
未改动的插件也会把 `source.commit` 和 `publishTimestamp` 更新到该 HEAD。这是不使用 tag 的
预期结果。

生成器读的是远端默认分支和 tag，所以重新生成之前要先推送 `main`。`.plugin-market-cache/`
是本地读取缓存，不会发布。

## 脚本

| 脚本 | 用途 |
|---|---|
| `scripts/check-repo.sh` | 生成索引前检查 Git 状态、`plugins.txt`、插件包清单和仓库结构。 |
| `scripts/build-index.sh` | 用 DSH 参考生成器从 `plugins.txt` 重新生成 `index.json`。 |
| `scripts/config/merge-config.sh` | 合并 `dsh-cost-meter` 的用户设置和本地 token，输出完整配置。 |

完整的流程、提交约定和插件边界见 [`AGENTS.md`](AGENTS.md)。
