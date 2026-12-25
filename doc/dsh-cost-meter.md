# dsh-cost-meter 配置

`dsh-cost-meter`（费用统计 / Cost）通过 npm 发布，市场源是 `plugins.txt` 中的包名
`dsh-cost-meter`，不需要 `plugins/<name>` 目录。

配置不再保存一份塞满插件默认值的示例，而是拆成用户设置和本地凭据：

| 文件 | 用途 | Git |
| --- | --- | --- |
| `config/dsh-cost-meter.settings.json` | 用户自定义设置，只写需要覆盖默认值的字段 | 提交 |
| `config/dsh-cost-meter.token.json` | 火山方舟的 AccessKey ID 和 SecretAccessKey | 忽略，不提交 |
| `config/dsh-cost-meter.local.json` | 合并脚本生成的完整导入文件，含真实凭据 | 忽略，不提交 |

`.gitignore` 排除了 `config/*.local.json` 和 `config/*.token.json`。插件默认值由
`dsh-cost-meter` 自己补齐，不要抄进设置文件；这样升级插件后新的默认值仍然生效。

## 用户设置

`config/dsh-cost-meter.settings.json` 对应
`$DSH_HOME/storages/cost-meter/ledger.json` 的 `config` 字段（`DSH_HOME` 默认是
`~/.dsh`），只包含用户覆盖项。当前保存的选择包括：

- 价格币种为 CNY，开启“含 Plan 总额”；
- 侧栏顺序为今日费用、余额、峰谷、火山方舟 Agent Plan；
- 启用火山方舟 Agent Plan 额度卡（侧栏和设置页，月费 49.9 CNY），保留额度横条
  跟随会话的偏好；
- 余额只使用官方渠道，把 `volcengine:deepseek-v4.1-flash` 归到
  `volcengine-agent` / `plan` 计费。

如果设置页保存了新的选择，把需要保留的字段同步到这里；只保留自定义值，不要把
API Key、Cookie 等凭据写进这个文件。

## 火山方舟凭据

`config/dsh-cost-meter.token.json` 只保存火山方舟共用的两个值（Agent Plan 与 Coding
Plan 共用）：

```json
{
  "VOLC_ACCESSKEY": "<AccessKey ID>",
  "VOLC_SECRETKEY": "<SecretAccessKey>"
}
```

这是本地文件，不要提交。创建时限制权限，例如在仓库根目录执行：

```sh
(umask 077; cat > config/dsh-cost-meter.token.json <<'JSON'
{
  "VOLC_ACCESSKEY": "你的 AccessKey ID",
  "VOLC_SECRETKEY": "你的 SecretAccessKey"
}
JSON
)
```

这两个键是 DSH 凭据库引用名 `VOLC_ACCESSKEY`、`VOLC_SECRETKEY` 的原文。AccessKey
需要 `ArkReadOnlyAccess` 和 `BillingCenterReadOnlyAccess` 权限。

## 合并配置

`scripts/config/merge-config.sh` 读取上述两个文件并输出带版本的完整设置文档：

```json
{
  "schemaVersion": 1,
  "plugin": "dsh-cost-meter",
  "config": {},
  "credentials": {
    "VOLC_ACCESSKEY": "...",
    "VOLC_SECRETKEY": "..."
  }
}
```

`config` 原样取自用户设置（只有覆盖项），`credentials` 原样取自 token 文件。脚本校验
JSON 结构和必填凭据，失败时只报告字段名或文件位置，不回显凭据。默认输出到标准输出，
也可在参数中指定设置文件和 token 文件：

```sh
scripts/config/merge-config.sh [settings.json] [token.json]
```

输出含真实凭据，需要落盘时只写入已被忽略的本地文件，并限制权限：

```sh
(umask 077; scripts/config/merge-config.sh > config/dsh-cost-meter.local.json)
```

## 在另一台机器上应用

1. 安装并启用插件，然后完全退出 DSH：

   ```sh
   dsh plugin --profile <profile> add dsh-cost-meter
   ```

   `<profile>` 换成目标 profile（例如 `web` 或 `desktop`）。从市场 Discover
   安装等价。

2. 在目标机器的仓库中编辑 `config/dsh-cost-meter.settings.json`，按上一节创建本地的
   `config/dsh-cost-meter.token.json`，再生成 `config/dsh-cost-meter.local.json`。

3. 合并 `config`。保留 ledger 里已有的其他字段和用量历史：

   ```sh
   node - <<'JS'
   const fs = require('node:fs')
   const os = require('node:os')
   const path = require('node:path')
   const source = JSON.parse(fs.readFileSync('config/dsh-cost-meter.local.json', 'utf8'))
   const file = path.join(os.homedir(), '.dsh', 'storages', 'cost-meter', 'ledger.json')
   fs.mkdirSync(path.dirname(file), { recursive: true })
   const ledger = fs.existsSync(file)
     ? JSON.parse(fs.readFileSync(file, 'utf8'))
     : { version: 1, config: {} }
   ledger.config = { ...(ledger.config ?? {}), ...source.config }
   const temp = `${file}.tmp`
   fs.writeFileSync(temp, `${JSON.stringify(ledger, null, 2)}\n`)
   fs.renameSync(temp, file)
   JS
   ```

   只合并覆盖项即可，插件会补齐默认值。`prices`、`fxRates`、`exchangeRate*`、
   `fetchedAt`、`priceSource` 等自动同步的价格、汇率或本机状态不要放进设置文件；
   新机器启动后由插件重新同步。

4. 写入凭据。任选一种：

   - 启动 DSH 后进入 **设置 → 费用 → 配额**，在火山方舟 Coding Plan 卡中填入
     AccessKey ID 和 SecretAccessKey，保存；
   - 或把 `config/dsh-cost-meter.local.json` 中 `credentials` 的两个键写进
     `$DSH_HOME/.credentials.yaml` 的 `refs` 下，保留已有 `records` 和其他 refs；
   - 或在启动 DSH 的环境中设置 `VOLC_ACCESSKEY`、`VOLC_SECRETKEY`。

5. 重启 DSH，在 **设置 → 费用** 确认：
   - 火山方舟 Agent Plan 卡已启用，位置为侧栏和设置页，月费 49.9 CNY；
   - 价格币种为 CNY，已开启“含 Plan 总额”；
   - 刷新后 Agent Plan 额度能正常查询，侧栏出现对应的额度卡。

## 安全

`config/dsh-cost-meter.token.json`、`config/dsh-cost-meter.local.json` 以及合并脚本的
标准输出都含真实火山引擎 AccessKey，权限应为 0600，并已被 `.gitignore` 排除。不要把
它们的内容贴进提交、issue 或公开消息；一旦泄露，在火山引擎控制台轮换 AK/SK，再更新
本机 token 文件。
