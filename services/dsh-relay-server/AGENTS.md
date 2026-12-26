# AGENTS.md — dsh-relay-server

## 仓库边界

本服务位于 `dsh-plugins` monorepo 的 `services/dsh-relay-server/`，是独立部署的私有 npm 包，
不是市场插件。保持自己的 `package.json`、锁文件、测试、预览和 Dockerfile；不引入 workspace，
生产运行时不依赖 `plugins/`、仓库根目录的运行时代码或其他服务。生产镜像以本目录为构建上下文，
只包含 `src/`、`public/` 和运行时依赖；`preview/`、`test/`、`doc/` 不进入镜像。中继通过镜像
提交号发布，不刷新插件市场索引。

## 预览交付

只有当前任务实际做了用户可见的改动时，才需要交付可运行的 relay preview 场景和预览链接；场景
必须和改动一起提交。网关、fake DSH 和场景扫描器在 `preview/` 永久保留；控制页前端在仓库根
`scripts/preview/control/`，与插件预览共用。场景在 `preview/scenarios/<id>/` 也永久保留。

- `npm run preview -- --scenario <id>` 启动一个场景；没有 `--scenario` 时只启动控制页。
  `/__preview?scenario=<id>` 是另一种显式激活方式。不得自动加载、自动选择或把旧场景叠加到
  当前场景上。
- 控制页的 HTML、样式、浏览器端无刷新切换与 `/__preview` 的 GET/POST 控制端点处理使用
  `scripts/preview/control/` 的共享实现，并支持关闭当前场景；关闭只停止当前 relay server 和
  fake DSH，保留网关和控制页。不得在 `preview/` 复制或分叉控制页；修改控制页行为只改共享实现，
  插件预览和中继预览同时生效。预览因此依赖 monorepo 检出，`preview/` 与共享控制页都不得进入
  生产镜像。
- 场景存在不等于场景生效。列举场景只读 `scenario.json`；只有选中场景才 import 它的入口模块，
  并且每次激活都创建隔离的数据库和 fake DSH，不复用旧场景的运行状态。
- 预览必须运行真实 relay server 的 `src/` 与 `public/`，只伪造 DSH 一侧、会话数据和外部连接。
  预览网关只监听回环地址，使用隔离的 `.preview/` 数据和临时端口；不得读取 `data/`，不得连接
  远程 DSH，不得发真实请求或产生模型调用费用。
- 预览不属于生产：`preview/` 不进入 Docker 镜像，真实 server 不注册 `/__preview`，也不要为
  预览在生产 `src/` 中增加开关。浏览器通过预览网关注入预置管理员会话；服务端鉴权、CSRF、
  Origin 和会话校验必须保持生效。
- 场景库和 fixture 随仓库提交；旧的场景可以过期，更新或删除是一次显式维护改动。回归测试
  放在 `test/`，不得依赖 `preview/` 的场景库。新增场景只放在实际改动的行为上。
- 只有当前任务实际做了用户可见的改动时，才在交付前启动并验证场景，并在最终回复给出命令、
  控制页 URL、场景 ID、目标链接、操作步骤、预期结果和实际验证。没有用户可见变化时说明为什么
  不需要场景即可，不要启动 preview，也不要给出预览链接。
- 是否需要预览链接只看当前任务有没有做用户可见的改动，与交付或清理流程无关。当前请求若只是
  合并、推送、发布、部署或清理，不要为了补预览链接或完成汇报格式而启动 preview；完成被要求的
  操作并汇报后停下。
