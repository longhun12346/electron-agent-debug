# 启动参数与改动生效

在 SKILL.md 工作流第 1、3 步之外的细节。

参数含义见 Electron 官方文档：[调试主进程](https://www.electronjs.org/docs/latest/tutorial/debugging-main-process)、[命令行开关](https://www.electronjs.org/docs/latest/api/command-line-switches)。参数怎么传进 Electron 取决于启动方式，并以 `electron_attach` 返回的通道状态确认是否生效。`--inspect` 和 `--remote-debugging-port` 打开的端口没有认证，同机的其他进程或用户都能连上并执行代码：只在本机开发环境用，用完关闭应用，多用户机器上要留意。

## 用项目自己的启动命令

应用必须由项目**自己的启动命令**启动，你只在这条命令上补调试参数，不绕开：

```text
原来：pnpm dev            → 现在：pnpm dev --inspect=9229 --remote-debugging-port=9333
原来：pnpm dev:desktop    → 现在：pnpm dev:desktop --inspect=9229 --remote-debugging-port=9333
原来：electron .          → 现在：electron . --inspect=9229 --remote-debugging-port=9333
```

包管理器会把 `--` 之后的参数原样交给脚本；参数走到 `electron` 进程才生效，中间任何一层丢掉参数，`electron_attach` 就连不上。

**禁止的绕开方式**（做了一件事，就等于换了被测对象）：

- 自己 `build` 后跑 `electron .`，或用项目的启动工具直接跑构建产物——跑的不是当前源码，热更新也没有了。
- 另写一个启动脚本、或在 dev 之外另起一个实例——两份额外的状态、缓存和端口，还可能连到错误的那一份。
- 新增或修改项目启动脚本、`package.json`、启动配置来“让应用能带调试端口跑起来”——这是改被测项目，不是诊断它。

**项目命令传不进参数时，按顺序处理，并写明换了什么、为什么**：

1. 用项目文档或 `README` 里写明的调试入口（例如脚本本来就提供了 `dev:debug`）。
2. 用启动工具自己的传参机制，不碰应用代码：环境变量（如 electron-vite 的 `V8_INSPECTOR_PORT` 传 `--inspect`、`REMOTE_DEBUGGING_PORT` 传 `--remote-debugging-port`；turbo 要带 `--env-mode=loose`）、或启动工具自带的开关（如 `electron-vite dev --inspect <I> --remoteDebuggingPort <R>`），见下面的“启动参数”表。
3. 只有第 1、2 条都不可行时，才可以问用户要不要临时改启动脚本来加参数——改配置文件属于改项目，**必须先经用户同意**，并在报告里注明“改了项目配置”。
4. 用户不同意、或没有可行入口时，报告 `BLOCKED`，写明卡在哪一层丢了参数。

**不要同时启动两份**：项目 dev 已经在跑时，先 `electron_attach` 查它有没有调试端口；没有就用同一份 dev 命令带参数重启，不要另开一个实例。

## 启动前检查

| 检查 | 怎么查 | 不查的后果 |
| --- | --- | --- |
| 环境里没有 `ELECTRON_RUN_AS_NODE=1` | `echo $env:ELECTRON_RUN_AS_NODE`（PowerShell）/ `printenv ELECTRON_RUN_AS_NODE` | Electron 按 Node 运行，主进程拿不到 `app`、不建窗口，renderer 通道不可用；宿主本身是 Electron 时（如桌面端 Agent）常带着这个变量 |
| 端口没被占用 | attach 报 `ECONNREFUSED` 之外的超时，或先跑一次 `electron_attach` 看端口上是什么 | 端口上是别的程序或上次没退干净的应用，会连到错误的进程 |
| 项目已装依赖、能直接启动 | 有 `node_modules`、启动命令可用 | 先去装依赖，不要为了“先跑起来”去构建或改项目配置 |

## 启动参数

`<I>` 是主进程调试端口，`<R>` 是 renderer 调试端口，都自选空闲端口（如 9229 / 9333）。命令行参数传不进去时（表格最后一行），不要靠猜环境变量：`ELECTRON_EXTRA_LAUNCH_ARGS` 对 Electron 没有作用（实测）。

| 项目的启动方式 | 怎么传 |
| --- | --- |
| `electron .`，或构建后直接运行 | `electron . --inspect=<I> --remote-debugging-port=<R>` |
| electron-vite（脚本是 `electron-vite dev`） | 在脚本后面加 `--inspect=<I> --remoteDebuggingPort=<R>`；脚本被包了一层时设环境变量 `V8_INSPECTOR_PORT=<I>`、`REMOTE_DEBUGGING_PORT=<R>` 再照常运行（已在 pnpm 加 turbo 包了两层的项目上实测：`pnpm dev:desktop` 前设这两个变量，electron 的命令行里出现了 `--inspect` 和 `--remote-debugging-port`；turbo 要带 `--env-mode=loose`，变量才会传下去）。第三个入口是 `ELECTRON_CLI_ARGS`（JSON 数组，如 `["--no-sandbox"]`），它和上面两个变量一样由 electron-vite 的 `startElectron()` 读入 `args`（源码 `dist/chunks/*.js` 确认，官方文档未写），参数传不进去时可以试 |
| Electron Forge | `electron-forge start --inspect-electron -- --remote-debugging-port=<R>`（官方文档的写法，未实测；主进程端口以 `electron_attach` 的结果为准） |
| vite-plugin-electron（脚本是 `vite`） | 插件默认用 `electron . --no-sandbox` 启动。按插件文档，在 `onstart({ startup })` 里调用 `startup(['.', '--no-sandbox', '--inspect=<I>', '--remote-debugging-port=<R>'])` 可以带参数；v1.0.0 起它也认环境变量 `ELECTRON_INSPECT`、`REMOTE_DEBUGGING_PORT`（以上来自插件文档，没有实测）。优先试环境变量；要改插件配置才走 `onstart`，这属于改项目，先问用户 |

注意 electron-vite 的两个开关**只在 `NODE_ENV_ELECTRON_VITE=development` 时生效**，`electron-vite build` / `preview` 下设了也不起作用（源码 `startElectron()` 确认）。electron-vite 只认 `--inspect[=port]`、`--inspectBrk[=port]`、`--remoteDebuggingPort`，不认裸的 `--remote-debugging-port`。

## 改动生效

各项目工具行为不同，本 Skill 未统一验证，以 `electron_status` 和日志实际观察为准。按这个顺序处理：

1. 项目有热更新或自动重启，就等它完成，不要重复手动操作。主进程、preload 的改动若被开发工具自动重启，原连接随进程失效，需重新 `electron_attach`，并确认重启后的进程仍带有 `--inspect` 和 `--remote-debugging-port`（是否沿用取决于项目的启动工具）。electron-vite 6 重启后沿用同一组端口（Windows、Linux、macOS 都看过）；但在 macOS 上，新进程可能抢在旧进程释放端口之前启动，固定的 `--inspect` 端口报 `address already in use`，新进程就没有调试口（`electron_attach` 连不上，应用输出里有 `Starting inspector … failed`）：再保存一次文件触发第二次重启，或停掉应用后用项目的启动命令重新启动。
2. 没有热更新：renderer 改动用 `electron_evaluate`（scope 为 renderer）执行 `location.reload()`；`ELECTRON_DEBUG_ALLOW_EVAL=0` 时求值不可用，改用项目已有的刷新方式。
3. 主进程改动必须重启应用。preload 改动至少要 reload 页面才会重新加载，拿不准就重启。
4. 无论哪种方式，都先用 `electron_wait_for` 等到就绪信号再取证据。
