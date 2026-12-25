# dsh-cost-meter 配置

`dsh-cost-meter`（费用统计 / Cost）通过 npm 发布，市场源是 `plugins.txt` 中的包名
`dsh-cost-meter`，不需要 `plugins/<name>` 目录。

本仓库保存一份可移植配置：

| 文件 | 用途 |
| --- | --- |
| `config/dsh-cost-meter.example.json` | 结构示例，凭据用占位符，可提交 |
| `config/dsh-cost-meter.local.json` | 实际配置，含真实 AccessKey，不提交 |

`.gitignore` 排除了 `config/*.local.json` 和 `config/*.secret.json`。
把真实配置交给别人时只传 `local.json`，不要提交它。

## 文件结构

```json
{
  "schemaVersion": 1,
  "plugin": "dsh-cost-meter",
  "config": {},
  "credentials": {
    "VOLC_ACCESSKEY": "",
    "VOLC_SECRETKEY": ""
  }
}
```

- `config` 对应 `$DSH_HOME/storages/cost-meter/ledger.json` 的 `config` 字段
  （`DSH_HOME` 默认是 `~/.dsh`）。它是插件设置页保存的全部插件配置。
- `credentials` 的键是 DSH 凭据库的引用名，值是凭据原文。它们不写入 ledger；
  插件通过 DSH 的凭据服务读取。当前配置只需要火山方舟共用的 `VOLC_ACCESSKEY`
  和 `VOLC_SECRETKEY`，Agent Plan 与 Coding Plan 共用这一组 AK/SK。
- `prices`、`fxRates`、`exchangeRate*`、`fetchedAt`、`priceSource`、
  `legacyAutoImportedAt`、`codexCompatHistoryAppliedAt` 是自动同步的价格目录、
  汇率或本机状态，不随配置迁移；新机器启动后由插件重新同步。

当前配置启用了火山方舟 Agent Plan 额度卡（显示在侧栏和设置页，月费 49.9 CNY），
价格币种为 CNY，开启“含 Plan 总额”，并把 `volcengine:deepseek-v4.1-flash`
归到 `volcengine-agent`。

## 在另一台机器上应用

1. 安装并启用插件，然后完全退出 DSH：

   ```sh
   dsh plugin --profile <profile> add dsh-cost-meter
   ```

   `<profile>` 换成目标 profile（例如 `web` 或 `desktop`）。从市场 Discover
   安装等价。

2. 把这台机器上的 `config/dsh-cost-meter.local.json` 放到目标机器的仓库里，
   然后合并其中的 `config`。保留 ledger 里已有的其他字段和用量历史：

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

   从示例文件起步时，`config` 里的大部分值是插件默认值；只填自己需要的字段也能
   工作。`prices` 等自动字段会被插件重新生成。

3. 写入凭据。任选一种：

   - 启动 DSH 后进入 **设置 → 费用 → 配额**，在火山方舟 Coding Plan 卡中填入
     AccessKey ID 和 SecretAccessKey，保存；
   - 或把 `credentials` 中的两个键写进 `$DSH_HOME/.credentials.yaml` 的 `refs`
     下，保留已有 `records` 和其他 refs；
   - 或在启动 DSH 的环境中设置 `VOLC_ACCESSKEY`、`VOLC_SECRETKEY`。

   AccessKey 需要 `ArkReadOnlyAccess` 和 `BillingCenterReadOnlyAccess` 权限。

4. 重启 DSH，在 **设置 → 费用** 确认：
   - 火山方舟 Agent Plan 卡已启用，位置为侧栏和设置页，月费 49.9 CNY；
   - 价格币种为 CNY，已开启“含 Plan 总额”；
   - 刷新后 Agent Plan 额度能正常查询，侧栏出现对应的额度卡。

## 安全

`config/dsh-cost-meter.local.json` 含真实火山引擎 AccessKey，权限为 0600，
已被 `.gitignore` 排除。不要把它的内容贴进提交、issue 或公开消息；一旦泄露，
在火山引擎控制台轮换 AK/SK，再更新本机配置。
