# dsh-keep-awake

让 Mac 在合盖后也保持唤醒运行，DSH 不会被系统休眠打断。

## 安装

在 DeepSeek Harness 的「插件」页打开 Discover（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到「防休眠」安装。也可以从本仓库安装：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-keep-awake'
```

安装后刷新页面。插件只在 macOS 上显示开关；其他系统上不提供可操作的界面。

## 开关在哪里

同一个开关同时出现在两个位置，状态一致：

- 会话标题栏的工具区，常驻在会话页；
- 首页新会话行，和工作区、模式、新建工作树并排；

开关始终显示月亮/太阳图标、「防休眠」和开关轨道。休眠允许时图标是月亮，阻止休眠时图标是太阳。

状态变化时，按钮会在「防休眠」后横向展开短暂显示灰色的提示文字（「授权中」「已开启」「已关闭」或失败原因），约 2 秒后自动收拢，只留下常驻的「防休眠」。取消管理员授权产生的「已取消授权」也会按时消失，不会一直留在页面上。

如果 macOS 的防休眠不是由本次 DSH 开启或管理的，开关会常驻显示灰色的「未管理」状态，不能直接切换。鼠标悬停或键盘聚焦时会出现红色警示卡片，说明可能的原因，并提供占满卡片宽度的黄色「恢复系统休眠」按钮（需要管理员授权）。恢复后开关恢复可用；如果要继续防休眠，可再次打开开关。未管理状态下退出 DSH 不会修改系统休眠设置。

打开开关后，DSH 会请求 macOS 管理员授权（配置了 Touch ID 时优先使用 Touch ID），然后关闭系统休眠。即使合盖，Mac 也会保持唤醒，DSH 可以继续运行；网络连接仍需由系统正常维持。

## 系统行为

macOS 上普通的防休眠断言（`caffeinate`、IOKit power assertion）只能阻止闲置休眠，无法阻止合盖休眠；唯一可靠的软件方式是 root 权限的 `pmset -a disablesleep 1`。

插件的实现分为两步：

1. 通过 `sudo` 的 Touch ID 授权，或系统自带的 AppleScript 管理员密码弹窗，请求一次管理员权限，把 `disablesleep` 设为 1。插件不接触、不保存管理员密码。
2. 以独立 session 启动一个只执行固定 `pmset` 命令的 root helper。helper 监视租约、停止标记和 DSH 进程；关闭开关、退出 DSH 或进程失联时会恢复 `disablesleep 0`。插件卸载时也会发出停止标记。插件还会通过 helper 的唯一脚本路径确认该进程仍在运行；helper 进程消失后，本次 DSH 不再把该设置算作自己管理的，界面转为未管理状态。

开关每次读取的是 macOS 的当前真实状态（`pmset -g`），因此其他工具改动休眠设置时界面也会跟着变化。如果休眠限制不是由当前 DSH 进程管理的，界面显示为未管理状态，普通开关不可点击；需要恢复时使用卡片中的「恢复系统休眠」按钮，这一步可能需要管理员授权。此状态下 DSH 退出不会修改该设置。

## Touch ID 授权

插件优先使用 macOS 的 Touch ID 授权，前提是本机同时满足：

- 有可用的 Touch ID，当前用户已启用指纹；
- `sudo` 的 PAM 配置中加载了 `pam_tid.so`（位于 `/etc/pam.d/sudo` 或 `/etc/pam.d/sudo_local`）。

满足条件时，开启或关闭开关会调用 `sudo` 请求授权，系统显示 Touch ID 提示，不再要求输入管理员密码。插件不读取、不保存密码，也不修改 PAM 或 sudoers 配置。

如果 Touch ID 不可用、被取消或没有通过，插件会回退到系统自带的管理员密码弹窗。在 macOS 14 及以上，如果 `sudo` 还没有启用 Touch ID，可以把下面这行加入 `/etc/pam.d/sudo_local`，再重新操作开关：

```text
auth       sufficient     pam_tid.so
```

也可以在终端里运行 `sudo -v`，确认这个配置已经生效。

## 注意事项

- 这是系统级设置，会暂停整台 Mac 的自动休眠，所有 DSH 会话和其他程序都受影响。
- 开启后 Mac 不会自动进入系统休眠，合盖时也不会，请勿放进包里。使用电池时同样生效。
- 合盖防休眠只保证系统不休眠，无法保证 Wi-Fi 不掉线，也无法在 DSH 自身退出后继续运行 DSH。
- 正常退出或重启 DSH 时，插件会等待本次启动的 helper 把 `disablesleep` 恢复为 0 后再让 DSH Host 退出。如果 DSH 或 helper 被强制结束，或者系统在恢复完成前断电，设置可能仍为 1；下次打开 DSH 时会显示为未管理状态。未管理状态下开关变灰、不可点击，退出 DSH 不会修改该设置。卡片中的「恢复系统休眠」或下面的命令可以恢复：

  ```sh
  sudo pmset -a disablesleep 0
  ```

- 当前只针对 M 芯片 Mac 和 macOS 27 验证；不承诺旧版 macOS 或其他架构的行为。

## 预览与检查

预览场景：

```sh
npm run preview -- dsh-keep-awake --scenario keep-awake-toggle
npm run preview -- dsh-keep-awake --scenario keep-awake-leftover
```

预览运行时会自动进入模拟模式，开关只修改预览内的模拟状态，不会改动这台 Mac 的真实休眠设置；控制页和场景说明会标明这是模拟模式。

离线检查：

```sh
npm --prefix plugins/dsh-keep-awake test
```

也可以直接运行 `node --test plugins/dsh-keep-awake/test/*.test.mjs`。检查覆盖 `pmset` 输出解析、root helper 脚本、helper 存活探测、控制器状态机、未管理状态、退出时的恢复等待、Touch ID 授权检测与回退、页面路由，以及 Client 半的两个可见位置、状态播报插槽的注册和渲染。helper 测试使用临时目录和假的 `pmset`，不需要管理员权限。

## 文件结构

```text
index.js               Host 入口
host/power.js          pmset 控制、管理员 helper、租约与状态机
host/http.js           /api/keep-awake 路由
client.js              两个位置共用的开关与轮询 store
locale/                插件标题和说明
preview/scenarios/     隔离预览场景
test/                  离线测试
```
