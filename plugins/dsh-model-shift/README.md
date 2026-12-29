# dsh-model-shift

这是一个为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 提供**按时间自动切换模型**的插件。

本插件基于 [jackhoog/dsh-model-shift](https://github.com/jackhoog/dsh-model-shift) 的 MIT 版本 fork，当前已适配 DSH `0.4.0-rc.1`，并新增 **DeepSeek 官方 API 忙时 / 闲时** 规则。

## 功能

- **通用排班保留**：规则由名称、时间依据、`provider` + `model`（可选 `reasoningEffort`）和备用模型组成；支持任意多条规则、规则优先级、跨午夜时段、星期、时区、首尾相接与手动排序。
- **新增 DeepSeek 官方时段**：每条规则的「时间依据」可选择：
  - 自定义星期与时段
  - DeepSeek 官方忙时
  - DeepSeek 官方闲时

  自定义规则与这两种官方时段规则可以在同一张规则表里混用。
- **到点切换**：新会话（含恢复的会话）在创建时采用当前档位；已打开的主会话在下一次请求前写入新的模型选择。子代理不单独切换。
- **切前探活**：用宿主 `llm` 服务解析目标路由；主目标不可用时依次尝试规则里的备用模型，全部不可用就保留原模型。
- **套餐账号不可用回退**：在输入框快捷面板或设置页「高级设置」打开「套餐不可用时改用官方 DeepSeek」后，如果当前规则的目标经 `dsh-cost-meter` 确认套餐账号、订阅或凭据不可用，新建会话改用官方 DeepSeek。官方目标取闲时规则里配置的官方模型（未配置时用 `deepseek-flash`），Provider 优先 `deepseek-account`，否则 `deepseek-official`。已打开会话保持原排班目标，切前探活已选中规则备用模型时不再覆盖；套餐数据加载中、未启用或只是临时查询失败时不会触发。
- **只列出可用模型**：设置页的 Provider / Model 选择器只保留 `llm.listModels()` 返回非空模型、且模型通过同一套探活的条目。未配置或未登录而返回空目录的 Provider（包括旧版 `volcengine-live` 兼容入口）以及探活失败的模型不会出现在选项里。模型目录和探活结果缓存 60 秒；点「重新读取」或快捷面板的刷新会立即重新检查。已保存但当前不可用的目标不会被自动替换，仍保留在规则中并标为不可用。
- **上下文窗口守卫**：当目标模型的上下文窗口装不下会话当前上下文（超过 90%）时，该会话不切，其余会话照切。
- **手动选择与会话固定**：在 DSH 模型选择器里选非排班模型时，输入框徽标变黄并显示「排班 · 手动临时」，面板会把当前会话的临时手动选择与全局排班目标分开显示；它只在本档内生效，跨档、重新应用或新建会话都会回到排班。在快捷面板的「当前会话 · 仅本会话」卡片点「固定当前模型」会把当前会话固定到它此刻正在使用的模型；之后在本会话里换模型也会继续固定到新模型，到点不切换、跨档保留，直到在同一张卡片点「恢复跟随排班」。暂停状态用红色、手动临时或会话固定等覆盖用黄色、正常排班用绿色。
- **清晰的实时保存状态页**：设置页「模型排班 / Model shift」先展示自动切换状态、当前规则与下次切换；规则以可展开卡片呈现，时区与安全选项收进「高级设置」，运行记录独立折叠。修改规则或开关后自动保存并应用，底部固定状态栏实时显示自动保存中、已保存、校验失败或正在保存；展开另一张规则卡片时会保持被点击卡片的屏幕位置不变。
- **输入框快捷面板**：输入框右侧的排班徽标用红色（暂停）、黄色（手动临时或会话固定）和绿色（正常排班）显示状态。面板把两类控制分成两张带作用范围的卡片：「自动切换 · 全局」卡片展示当前规则与下次切换，并用开关暂停或恢复所有会话的自动切换；「当前会话 · 仅本会话」卡片始终展示本会话的模型、跟随/固定状态以及对应的固定或恢复按钮。暂停全局自动切换不会改变已选模型；暂停或关闭自动切换时仍可固定本会话，取消固定只清除固定状态、不会立刻切换模型。全局规则统一在设置页修改，避免在快捷面板里误改规则。
- **中英文界面**：界面文案通过 DSH Client locale 服务提供，跟随应用语言切换。

## 安全默认值

首次安装时排班**默认关闭**，不会静默切换任何会话。默认附两条可直接修改的示例规则：

| 规则 | 时间依据 | 示例目标 |
| --- | --- | --- |
| DeepSeek 官方忙时 | DeepSeek 官方忙时 | `volcengine` / `deepseek-v4.1-flash`（火山方舟 Agent Plan 模型别名；需先配置 `volcengine` 路由） |
| DeepSeek 官方闲时 | DeepSeek 官方闲时 | `deepseek-account` / `deepseek-flash`（优先；需登录 DeepSeek 账号） |

DSH `0.4.0-rc.1` 的内置 DeepSeek 路由提供 `deepseek-flash`（DeepSeek-V4.1-Flash）与 `deepseek-v4-pro`；其中 `deepseek-account` 需要登录账号，`deepseek-official` 需要配置 API Key。DSH 的内置模型目录不含 `volcengine` 路由：只有先在 Models / profile 中配置提供 `deepseek-v4.1-flash` 的火山方舟（例如 `llm-pi-ai` 自定义 Provider）后，忙时示例才能解析和选择。你的 provider id 或已启用模型可以不同，在设置页下拉框选择实际配置即可；如果只配置了 DeepSeek API Key 而未登录账号，请把闲时示例改为 `deepseek-official` / `deepseek-flash`。未配置或未登录导致目录为空的 Provider 不会出现在选项里。勾选「启用自动切换」后更改会自动保存并开始工作。

## 安装

在 DeepSeek Harness 的「插件」页打开 **Discover**（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到本插件后安装。

也可以直接从本仓库安装到对应 profile：

```sh
# Desktop
dsh plugin --profile desktop add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-model-shift'

# Web profile
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-model-shift'
```

直接安装跟随本仓库的 `main` 分支，升级时需要重新执行该命令；从 Discover 安装的版本由市场索引管理。

安装或更新后重载对应端，打开 **设置 → 模型排班**（英文界面为 **Settings → Model shift**）。

## DeepSeek 官方 API 时段

以 [DeepSeek 官方 API 定价页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 在 2026-12-21 的口径为准：

- **忙时**：北京时间周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00。
- **闲时**：其余所有时间，包括周末、法定节假日及工作日其余时间。
- 调休补班的周末仍按周末（闲时）处理；官方规则看的是星期一至星期五，而不是实际工作日历。

内置节假日数据覆盖 **2026–2027 年**，来自中国政府网发布的国务院办公厅节假日安排，并使用 [holiday-cn](https://github.com/NateScarlet/holiday-cn) 的 MIT 结构化数据核对。数据在 `lib/deepseek-calendar.js` 中。

- 官方时段规则**始终按北京时间（Asia/Shanghai）判断**；上方「时区」只影响自定义规则和状态时间显示。
- 超出节假日表覆盖年份时，插件仍按「周一至周五固定忙时、周末全天闲时」判断，并在设置页与状态接口给出提示；此时未识别的法定节假日会按普通工作日处理。官方规则若有调整，也需要同步更新内置表。

## 使用

1. 打开 **设置 → 模型排班**，先看「自动切换」总览。若出现「目标不在当前模型目录」的提示，可点「改用建议目标」或展开对应规则重新选择 `Provider` / `Model`。
2. 修改已有规则时点规则卡片展开；需要新档位时点「添加规则」，新规则会放在最上方并自动展开。时间依据可选自定义、官方忙时或官方闲时；推理等级与备用模型收在「更多选项」。
3. 在「高级设置」里按需调整时区、巡检间隔、切前探活、上下文窗口守卫、时段首尾衔接与「套餐不可用时改用官方 DeepSeek」。然后打开「启用自动切换」；每次有效修改都会自动保存并应用，无需点保存。输入过程中会短暂防抖，未满足校验条件的草稿不会提交，底部状态栏会明确提示「自动保存中」「正在保存」「已自动保存」或需要修正的项。
4. 需要立即按当前时段切换已打开的会话时点总览里的「立即切换」；在输入框右侧的档位徽标里，用「自动切换 · 全局」的开关暂停或恢复所有会话，用「当前会话 · 仅本会话」卡片固定或恢复跟随当前会话。

> 到点后，新会话和已经打开的主会话都会采用当前档位。跨供应商切换后，旧会话的上下文通常无法复用新供应商的提示缓存，这是当前行为明确的取舍。

## 数据与诊断

- 排班文档：`$DSH_HOME/plugins/model-shift/schedule.json`（设置页实时写入；也可直接编辑后点「重新读取」）。
- 诊断：`$DSH_HOME/plugins/model-shift/status.json`，记录最近一次执行、DeepSeek 官方时段判断与跳过原因。
- 状态接口与 `model_shift_status` 工具返回 `planFallback`，包含当前规则映射到的 cost-meter 套餐、查询状态和将要改用的官方目标。
- 巡检间隔默认 20 秒，可在面板修改；边界最多延后这个间隔生效。
- 插件不把排班目标写成 profile 的默认模型。DSH 原生模型选择器每次选择都会把所选模型写入 `agent-default-model`；插件检测到这种写入后，会排在它之后恢复原默认值，避免一次临时选择污染后续新会话。若启用中的排班发现旧默认值仍指向 `deepseek-official` 而 `deepseek-account` 已注册，会把默认值修正为 account 路由；不会留下插件自己的其他默认模型配置。

## 开发与测试

要求 Node.js 24+。运行时没有第三方依赖，也不需构建。

```sh
npm test                   # 引擎、DeepSeek 时段表、Host 行为、Client 模块与真实 DSH 0.4 集成共 65 项测试
node --check lib/index.js
node --check lib/engine.js
node --check lib/deepseek-calendar.js
node --check lib/client.js
```

`npm test` 运行 `test/*.test.mjs`。其中集成用例通过 `DSH_BIN`、已安装的 Desktop CLI（Windows/macOS）或 `PATH` 上的 `dsh` 寻找 0.4.x CLI；它在隔离的临时 `DSH_HOME` 和 web profile 中加载本插件，验证 `model_shift_status` 与 Agent 创建/恢复时的模型切换，只配置 loopback 假 Provider 元数据，不发起模型请求，也不修改真实 profile。找不到 0.4 CLI 时该用例会跳过。

目录：

| 路径 | 作用 |
| --- | --- |
| `lib/engine.js` | 纯排班引擎：自定义规则、DeepSeek 规则、跨午夜、下次切换 |
| `lib/deepseek-calendar.js` | DeepSeek 官方忙/闲时判断与法定节假日表 |
| `lib/time.js` | 时区墙钟解析 |
| `lib/index.js` | Host：巡检、探活、可用模型目录、回退、上下文守卫、模型钉住、`agent/created`、HTTP 路由、工具 |
| `lib/client.js` | Client：中英文设置页、规则编辑器、输入框徽标 |
| `locale/{zh,en}.json` | 插件市场标题、描述与详情文档入口 |
| `test/` | Node 原生测试；`integration.test.mjs` 使用真实 DSH 0.4 CLI |
| `docs/DESIGN.md` | 上游 v0.1 设计记录（历史背景，版本与接口以 README 为准） |
| `docs/DETAIL.md` | 插件详情页 |

## 边界

- 只切换主会话；子代理跟随父会话，不单独切换。
- 套餐账号不可用回退依赖已安装并启用的 `dsh-cost-meter`，只读取它已有的套餐状态，不额外请求上游。没有可用的官方 DeepSeek 路由、规则已有可用的备用模型，或 cost-meter 未启用/正在加载/临时查询失败时不会触发。
- 探活只验证路由与模型元数据可解析（8 秒超时按不可用处理），不代表上游此刻一定不返回 429 或限流；它不能替代一次真实模型调用。
- 模型选择器复用了同一探活：探活失败或仍在 60 秒缓存内的失败结果都会暂时隐藏对应模型；Provider 返回空模型目录时整个 Provider 不显示。未配置 Provider 能否被准确识别取决于 DSH 适配器的 `listModels()` 是否按认证状态返回目录。
- `reasoningEffort` 使用目标模型的适配器默认值；切换到备用模型时不沿用主目标的推理档位。
- 不要同时启用其它会重写模型选择的排班/故障转移插件；它们可能互相覆盖。本 fork 与原版 `dsh-model-shift` 使用同一个包名，不能同时安装。
- 当前在 DSH `0.4.0-rc.1` 上验证；`engines.dsh` 声明为 `^0.4.0-rc.1`。

## 归属与许可

- 上游：[jackhoog/dsh-model-shift](https://github.com/jackhoog/dsh-model-shift)（MIT），原设计与实现版权归原作者所有。
- Fork 维护：[chofuhoyu/dsh-plugins/plugins/dsh-model-shift](https://github.com/chofuhoyu/dsh-plugins/tree/main/plugins/dsh-model-shift)。
- 节假日结构化数据参考 [NateScarlet/holiday-cn](https://github.com/NateScarlet/holiday-cn)（MIT）；官方依据为中国政府网 2026、2027 年节假日安排通知。
- 本项目使用 [MIT License](LICENSE)。
