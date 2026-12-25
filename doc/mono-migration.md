# dsh-plugins 纯 monorepo 迁移交接

状态：待执行。基线日期：2026-12-25。读者：实际执行迁移的 agent。

本文只记录已经确定的目标、约束和步骤；执行前先按仓库当前状态核对本文中的路径、版本和脚本。
仓库规则以根目录的 `AGENTS.md` 为准。除新增本文件外，本文没有修改仓库文件。

## 目标与已确定的方案

- 把 `plugins/<name>` 从 Git submodule 改成普通目录，删除 `.gitmodules` 和各插件的 gitlink。
- 本仓库继续同时承担两个职责：插件市场索引仓库，以及插件的 Git 分发仓库。
- 市场索引中，每个 Git 插件的来源改为本仓库，带 `path: "plugins/<name>"`。市场索引的公开地址
  保持不变，设备不需要更换索引地址。
- 不再用每个插件各自的 GitHub 仓库做新版本的开发或分发，也不再为每个插件保留镜像仓库。
- 不引入 npm 发布流程；现有从 npm registry 安装的条目继续保留。
- 不迁移旧版本历史。本仓库的 Git 历史从迁移提交开始，旧插件的提交、分支和 tag 留在各自的原
  仓库中。新索引只列出迁移后默认分支上的当前版本；以后是否用 tag 保留更多版本另行决定。
- 旧插件仓库保留作历史归档，不删除。等使用这些插件的设备都换源重装完成后，再把旧仓库设为只读
  或归档。
- 不引入 JavaScript workspace。参考生成器在没有工作区声明时会扫描三层目录，`plugins/<name>`
  是第二层，已经能被发现。各插件继续保留自己的 `package-lock.json` 和 npm 开发方式。本次不要
  添加 `pnpm-workspace.yaml` 或把锁文件迁移到 pnpm/npm workspace。

## 当前基线

执行前用下列命令重新确认，不要只信本文的数字：

```sh
git remote -v
git submodule status
cat .gitmodules
cat plugins.txt
for d in plugins/*; do node -e "const p=require('./$d/package.json'); console.log(p.name, p.version)"; done
```

2026-12-25 的基线是：

- 远端：`https://github.com/chofuhoyu/dsh-plugins`（SSH 配置为 `git@github.com:chofuhoyu/dsh-plugins.git`）。
- 四个 submodule：`dsh-always-auto` 0.2.0、`dsh-auto-review-feedback` 0.6.5、`dsh-bark` 0.6.8、
  `dsh-model-shift` 0.2.3。
- `plugins.txt` 中有这四个插件各自的 GitHub URL，以及两个 npm 包名
  `dsh-volcengine-plugin`、`dsh-cost-meter`。
- 市场索引地址仍是
  `https://raw.githubusercontent.com/chofuhoyu/dsh-plugins/main/index.json`。
- 参考生成器在 DSH checkout 的 `apps/plugin-market-generator/`。DSH checkout 当前位于
  `/Users/ryohai/Code/deepseek-harness`，实际路径以环境变量 `DSH_REPO` 为准。

## 执行前检查

1. 检查父仓库和四个子模块都没有未提交改动；如果有未提交、未跟踪且未被忽略的文件，或子模块有
   未推送提交，停下来问用户，不能为了迁移丢弃它们。
2. 确认迁移使用的插件代码基线。默认可以把每个子模块 fetch 到各自 `origin/main` 的最新提交，
   记录每个仓库的提交 SHA，再开始改造。若用户要求保留当前 pin 的版本，按用户的指示固定。
3. 生成新索引必须先把这个仓库的新 `main` 推到 GitHub，因为生成器读远端默认分支。推送 `main`
   属于用户明确要求才执行的操作；执行前确认用户已经在本次任务中授权推送。没有授权时，完成
   本地改造和验证后停下，说明索引需要等推送后才能生成。
4. 在迁移分支或 worktree 中做改造，不要直接改写已发布历史。不要 force push，不要 rebase
   `main`。后续合并、推送和清理仍按 `AGENTS.md` 的规则执行。

## 仓库改造

### 把 submodule 转成普通目录

当前插件目录里有指向父仓库 `.git/modules` 的 `.git` 文件。必须保留文件内容，只去掉 Git 对其
独立仓库的身份认定。不要运行 `git submodule deinit`，它会移除工作区内容；也不要用不带
`--cached` 的 `git rm` 删除插件目录。

建议先记录每个子模块实际跟踪的文件，迁移后对照，避免把未跟踪文件误提交：

```sh
mkdir -p /tmp/dsh-plugins-migration
for d in plugins/*; do
  name=$(basename "$d")
  git -C "$d" ls-files | sort > "/tmp/dsh-plugins-migration/$name.tracked"
done
```

然后执行：

```sh
git rm .gitmodules
git rm --cached \
  plugins/dsh-always-auto \
  plugins/dsh-auto-review-feedback \
  plugins/dsh-bark \
  plugins/dsh-model-shift

for d in plugins/*; do
  if [ -f "$d/.git" ]; then
    rm "$d/.git"
  elif [ -e "$d/.git" ]; then
    echo "插件目录里出现 .git 目录，先人工确认再处理：$d" >&2
    exit 1
  fi
done

git add plugins
git diff --cached --stat
git diff --cached --summary
```

检查要点：

- `git ls-files --stage | grep '^160000'` 不再有输出，插件文件以普通文件模式被跟踪。
- `.gitmodules` 不再存在，`git submodule status` 为空。
- 每个插件迁移后跟踪的文件列表与迁移前 `git -C "$d" ls-files` 的记录一致。`node_modules`、
  构建缓存等被插件自己的 `.gitignore` 和根 `.gitignore` 忽略的文件不应被提交。
- 各插件自己的 `.gitignore` 保留，继续在其目录生效。
- 根目录的 `.git/modules/` 只是本地遗留数据，不属于提交内容；确认不再需要后可以手工删除，
  不要提交它。

转换提交本身就是一次完整的结构变更，提交信息应说明“把插件从 submodule 改为普通目录”以及
原因。不要为了保留旧提交而把旧插件仓库的历史合并进来，这不在本次范围内。

### 更新 `plugins.txt`

删除四个插件各自的 GitHub URL，改成只列一次本仓库的 HTTPS URL，并保留两个 npm 包：

```text
https://github.com/chofuhoyu/dsh-plugins
dsh-volcengine-plugin
dsh-cost-meter
```

保留文件开头的注释风格，但要改写说明：这个 URL 是本仓库，生成器会扫描其中 `plugins/*`；
不要再按插件逐个列仓库。不要在列表里同时保留旧插件仓库 URL 和本仓库 URL，因为生成器遇到
同名插件时取第一个来源，容易得到意外的来源。

注意：所有 Git 插件将来自同一个源，索引中的插件展示顺序会变成生成器扫描目录的顺序，不再是
原来按 `plugins.txt` 逐行排列的插件顺序。这是 monorepo 源的预期结果，不需要手工编辑
`index.json`。

### 更新脚本

- 删除 `scripts/check-submodules.sh`。它检查的是 submodule 状态，转换后没有意义。
- 删除或改写 `scripts/add-plugin.sh`。新插件只是在 `plugins/<name>` 建一个普通目录，不再需要
  创建 submodule 或向 `plugins.txt` 追加单个仓库 URL。
- 增加一个迁移后的索引前检查，建议命名为 `scripts/check-repo.sh`，至少检查：
  - 工作区干净，或者明确只检查已提交状态；
  - 当前在分支上，配置了 upstream，且没有未推送的提交；
  - 所有 `plugins/*/package.json` 都是非 private、声明了 `dsh.bundle.patch` 且包名唯一的包；
  - `plugins.txt` 包含本仓库的 HTTPS URL 且只出现一次，没有残留的插件独立仓库 URL；
  - 仓库中没有 submodule gitlink 或 `.gitmodules`。
  这个脚本替代原来的 submodule 检查，供生成索引前运行。
- 修改 `scripts/build-index.sh`：删除“拒绝把本仓库写进 `plugins.txt`”的条件和注释。保留
  `DSH_REPO`、标题、描述和生成器调用。生成器仍然读远端，所以检查应在推送迁移提交之后、
  生成索引之前运行。
- 更新 `scripts/` 下其他脚本和说明中的 submodule 假设，不要留下会让人重新创建 submodule 的
  示例。

### 处理插件内嵌的 GitHub 配置

`plugins/dsh-auto-review-feedback/.github/workflows/ci.yml` 是旧插件仓库的仓库级 CI。扁平化后，
GitHub 只会读取根目录的 `.github/workflows/`，子目录里的 workflow 不会生效。应把它搬到
根目录的 workflow，并把 step 的工作目录设为 `plugins/dsh-auto-review-feedback`，继续使用该
目录自己的 `package-lock.json` 跑 `npm ci` 和 `npm run check`；如果决定不保留它，要明确
删除并在迁移报告中说明，不能留在原位造成“还有 CI”的错觉。不要顺手把其他插件的 npm
配置改成 workspace。

### 更新插件元数据和说明

对每个 `plugins/<name>/package.json`：

- 确认没有 `"private": true`，仍有 `dsh.bundle.patch`、`name`、`version`。
- 把 `repository` 指向本仓库，并加上 `directory`；没有 `repository` 的插件补上。格式为：

  ```json
  "repository": {
    "type": "git",
    "url": "git+https://github.com/chofuhoyu/dsh-plugins.git",
    "directory": "plugins/<name>"
  }
  ```

  这样市场详情页的“源码”链接会指向 monorepo 中的正确子目录。

对插件 README 和其他用户文档：

- 安装段不要再把 `github:chofuhoyu/<旧插件仓库>` 作为主要安装方式。优先引导用户从市场索引的
  Discover 安装；如果保留直接 CLI 示例，必须使用本仓库的 Git 地址和
  `path:/plugins/<name>`，不能继续指向旧独立仓库作为新版本来源。
- 旧仓库的链接如果只是历史背景、贡献来源或归档说明，可以保留；但不要留下会让用户以为旧仓库
  仍在持续发布新版本的安装说明。
- 特别检查这几个现有安装说明：`dsh-always-auto`、`dsh-auto-review-feedback`、`dsh-bark`、
  `dsh-model-shift` 的 `README.md`（以及 `README.en.md`）。

### 重写根目录文档

`README.md` 和 `AGENTS.md` 目前都大量描述 submodule。必须整体改写，不要只改其中一两句。
需要保留的通用规则：提交规范、合并/推送/清理需要明确授权、业务逻辑兼容检查、关联项目表、
生产环境规则、DSH worktree 使用规则、npm-only 插件的处理。

删除或替换为以下内容：

- 子模块 clone、`--recurse-submodules`、`git submodule update`；
- 插件 clone 后的独立分支、在插件目录里提交、父仓库更新 gitlink；
- `check-submodules.sh`、`add-plugin.sh`、`plugins/<name>` 必须是独立仓库；
- `v<version>` 全局 tag 和“父 pin 与索引发布提交可以不同”的旧说明。

新的开发流程应写成：在根仓库/worktree 里直接编辑 `plugins/<name>`，运行该插件自己的检查，
在根仓库提交。DSH worktree 仍然可以用于并行开发，但插件代码不再有各自的仓库分支。

新的发布流程应写成：

1. 修改插件的 `package.json` 版本（默认只递增最后一位，按现有规则）；
2. 在根仓库提交版本变更，例如 `[release] Bump dsh-bark to 0.6.9`；
3. 推送 `main`；
4. 运行迁移后的检查脚本和 `scripts/build-index.sh`，生成并提交新的 `index.json`。

本次迁移不在这条流程里创建 tag，也不在迁移提交上补打旧版本的 tag。以后如果用户明确需要
在市场里保留多个版本，再另外决定是否使用 `<包名>@<版本>` 形式的 Git tag；不要把它和本次
迁移混在一起。市场索引可以只靠默认分支当前版本工作。

## 生成并发布新索引

顺序很关键：参考生成器读取远端默认分支和 tag，不读本地工作区。

1. 完成本地改造和验证，提交迁移提交。此时可以先不提交重新生成的 `index.json`。
2. 在用户已授权推送的前提下，把迁移提交推到 GitHub 的 `main`。推送后确认远端
   `plugins/<name>` 是普通文件，且本仓库可以直接被生成器读取。
3. 运行：

   ```sh
   ./scripts/check-repo.sh
   DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh
   ```

4. 检查新的 `index.json`：
   - 每个 Git 插件的版本 `source.type` 是 `git`；
   - `source.url` 是本仓库的 HTTPS URL；
   - `source.path` 是 `plugins/<name>`；
   - `source.commit` 是本仓库远端默认分支上的提交；
   - `dsh-volcengine-plugin` 和 `dsh-cost-meter` 仍由 npm 提供；
   - 没有任何旧独立插件仓库 URL 作为来源。
   `source.commit` 通常指向迁移提交，而不是紧接着新增 `index.json` 的提交；这是正常的，
   因为插件包内容在那个提交上已经存在，不要为了把它改成最新提交而反复生成。
   另外，本次不使用版本 tag，生成器会把默认分支 HEAD 当作每个包的当前发布提交：任何一次
   推送后重新生成索引，未改动的插件也会把 `source.commit` 和 `publishTimestamp` 更新到该
   HEAD。这是不使用 tag 的预期代价；如果以后需要固定每个包的发布提交或保留旧版本，再使用
   `<包名>@<版本>` tag。
5. 提交 `index.json`，提交信息可用 `[index] ...`，再次运行仓库检查（如果检查脚本包含
   index 一致性检查），然后推送。索引的公开地址不变。

生成器如果因网络或其他源失败返回非零状态，不要强行提交不完整或未刷新的索引；先处理失败
原因。不要手工编辑 `index.json`。

## 设备迁移

旧设备上的插件运行不依赖市场索引，已安装的代码在本地 `node_modules` 中。索引更新后，旧的
Git 安装记录仍指向旧插件仓库，DSH 不会把它视为同源的原地更新，因为仓库和 `path` 都变了。
所以每台受控设备需要换源重装一次；从 npm 安装的插件不用处理。

对每台设备和每个 profile：

1. 先备份 profile 的 `package.json`、`cordis.patch.yml`、`pnpm-lock.yaml` 等文件。
2. 确认 DSH 已更新到目标版本，市场索引源仍指向原来的索引 URL，并刷新索引。
3. 对每个之前从 Git 安装的插件，先在插件页 Remove（不要尝试点 Update 跨仓库迁移）。
4. 从 Discover 重新安装该插件，确认安装的是新索引中的版本，安装来源为
   `dsh-plugins` + `path: plugins/<name>`。
5. 验证插件能加载，修正或确认配置。DSH 移除 bundle 通常只取消选择并移除依赖，不会清理
   profile 的 `cordis.patch.yml` 配置；但插件自己保存的凭据或数据是否保留取决于插件实现，
   重装前要确认。

等所有设备都完成重装后，再归档或把旧插件仓库设为只读。旧仓库的 tag 和 commit 继续留在
那里，作为历史版本和旧安装 spec 的归档。

## 验证清单

- 根仓库和四个插件各自的检查通过。插件目录内的检查命令以其 `package.json` 为准；已知可用的
  命令包括：
  - `dsh-always-auto`: `npm --prefix plugins/dsh-always-auto run check`；
  - `dsh-auto-review-feedback`: `npm --prefix plugins/dsh-auto-review-feedback run check`；
  - `dsh-bark`: `node plugins/dsh-bark/scripts/check-client.mjs` 和
    `node plugins/dsh-bark/scripts/smoke.mjs`；
  - `dsh-model-shift`: `npm --prefix plugins/dsh-model-shift test`。
  如果 `node_modules` 不存在，按插件自己的锁文件安装依赖，不要从根目录强行安装。
- 用新的 `index.json` 在临时 profile 中从市场安装至少一个 Git 插件，最好再覆盖一个有构建步骤
  的插件，确认 `path` 安装、bundle 激活和插件功能正常。可以用新的 Git commit 构造临时安装
  spec 做这一步，不要把临时 profile 或安装日志提交到仓库。
- 确认安装后的 profile 依赖记录指向本仓库的 Git spec，并且带 `path:/plugins/<name>`。
- 确认所有插件包仍能脱离 monorepo 单独安装，没有引入 `workspace:` 运行时依赖。
- 确认根目录没有 `.gitmodules`、没有 gitlink、没有遗留的 submodule 开发说明。
- 确认没有子目录 `.github/workflows/` 被误认为仍在生效。

## 回滚

迁移提交在推送前可以直接留在分支上不合并。推送后，旧插件仓库仍然保留，恢复市场的旧索引内容
时可以从 Git 历史取回旧的 `index.json` 并单独回退索引文件，不必回退整个仓库结构。不要删除旧
插件仓库，也不要用 force push 改写已经推送的 `main`。

## 完成标准

- `plugins/` 下所有插件由本仓库以普通文件跟踪，`.gitmodules` 和 gitlink 已移除。
- `plugins.txt` 只通过本仓库 URL 分发所有 Git 插件，npm 条目仍在。
- 新索引由参考生成器生成，所有插件版本的 Git `source` 都带正确的 `url`、`commit` 和
  `path`，且索引地址没有变化。
- 仓库检查脚本、各插件检查、临时 profile 安装验证通过。
- 根 `README.md`、`AGENTS.md`、脚本和插件安装说明不再包含会继续使用旧 submodule/独立插件
  仓库流程的指引。
- 旧插件仓库已保留归档，设备迁移清单已交给用户或在用户授权下完成。

## 相关源码和文档

- 生成器发现 Git 仓库中 bundle 包的规则：
  `DSH_REPO/apps/plugin-market-generator/README.md` 的 “What gets listed” 一节。
- Git 源索引格式和安装 spec：
  `DSH_REPO/docs/user/guide/plugin-market.md` 的 index format 一节。
- DSH 判断 Git 插件是否能原地更新时，要求已安装拷贝和新版本都指向同一个仓库和同一个
  `path`，见 `DSH_REPO/packages/boot/plugin-market/src/index.ts` 的 `listingOf`；Git 安装
  origin 的解析见 `DSH_REPO/packages/boot/plugin-manager/src/install-spec.ts` 的
  `pinnedGitOrigin`。
- 现有仓库流程：根目录 `README.md`、`AGENTS.md` 和 `scripts/`。这些是改造对象，不是迁移后
  的规范。
