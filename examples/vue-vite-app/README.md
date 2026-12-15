# Vue + Vite：官方工具回归夹具

任务板由 electron-vite、Vue、Pinia、Router 与 preload/IPC 构成，任务存在独立 JSON 文件；搜索由 `task-indexer` utility 完成。
3.0 使用官方 `node inspect` 与 `chrome-devtools-mcp` 的公开 CLI 做**脚本化工具回归**，不再调用本仓库旧 MCP。

## 准备与运行

案例依赖按自己的 lockfile 安装；外部工具需先获得安装授权；需要安装时先查询 npm 当前稳定版，核对候选版本并安装具体版本，长期配置不写 `@latest`。没有工具时不自动下载或安装。

```text
npm ci --prefix examples/vue-vite-app
node examples/vue-vite-app/node_modules/electron/install.js
```

当前 lock 中的 Electron 包没有 `postinstall`，而 electron-vite 启动前直接读取其 `path.txt`；只运行 `npm ci` 不足以准备二进制。第二条命令显式调用已安装、已锁定包的官方安装入口，可能下载匹配的 Electron 二进制，须包含在安装授权内。CI 将准备与回归分开，缺二进制时不能算接入/业务通过。

将 `CHROME_DEVTOOLS_CLI_ENTRY` 指向已安装的 `chrome-devtools-mcp`（实际安装版本与入口以核对结果为准）：

```powershell
$env:CHROME_DEVTOOLS_CLI_ENTRY = '<approved-tool-directory>/node_modules/chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools.js'
npm run test:e2e
node examples/vue-vite-app/smoke.mjs healthy utility
```

这只是当前命令环境，不修改全局 PATH/MCP。Linux 图形环境与其他平台尚需独立组合验证，不由旧 MCP CI 自动继承。

实际应用入口始终是项目自己的 `electron-vite dev --watch --inspect <I> --remoteDebuggingPort <R>`，不 build 后另起裸 Electron。
每个浏览器驱动使用独立 UUID daemon，明确 browserUrl，限制路径到临时目录；结束只停止该 daemon，不停止用户的默认浏览器。

## 场景

| 名称 | 断言 |
| --- | --- |
| healthy | 真实中文输入/添加/搜索、独立文件与索引结果、trusted 事件、有效截图 |
| ipc-channel | 真实点击后的新 renderer 错误与实际 main invoke 状态，不使用旧错误 |
| missing-field | 真实添加后 TypeError 与页面计数/行数不一致 |
| stale-add | 旧失败后重新真实添加，当前成功结果不被旧错误污染 |
| damaged-data | 原数据不变，reload 重现加载失败；不能将晚 attach 的空日志当健康 |
| main-window | main 实际 PID/空窗口与创建错误，不强求 page |
| preload | 实际 preload/bridge 不可用，结合两侧证据 |
| silent-send | 真实 Sync 后核对两侧 channel 与 listenerCount，不以 timeout 单独猜原因 |
| utility | 当前 service/PID、显式端口激活、真实索引/搜索与文件结果 |
| windows | 两窗口与已打开 DevTools/旧噪声下选对 Task Board；reload 后断言 console 噪声，main 核对 DevTools 已打开，默认 provider 列表只含 Settings 与 Task Board 两个业务页面（已核对版本默认不列 devtools:// 目标，实际行为按安装版本核对） |
| hmr | 隔离项目副本修改 Vue，页面更新而运行标记/main PID 不变 |
| main-restart | 隔离副本 main 改动触发真实自动重启，新 PID/代码标记与恢复后输入 |
| lifecycle | reload、替换窗口后重新发现页面与引用 |
| crash-and-exit | main 控制崩溃/恢复，重新读取实际页面，项目启动进程报告退出码 |
| utility-restart | 隔离副本的项目恢复策略、实际非零退出、新 utility PID/显式重新接入、索引与真实搜索 |
| same-title-windows | 两个同名同 URL 窗口先拒绝歧义，再按所属窗口标记消歧，只操作正确页面 |
| frames | 同源 iframe 的新快照 uid、真实输入/点击和子 frame 结果 |
| webview | main 确认真实 guest；显式实验选项后发现，宿主文本框已聚焦的条件下选页/真实 click/type_text，核对 guest 结果、trusted 事件和宿主输入未被修改 |
| window-visibility | main 核对隐藏/最小化状态，有界截图尝试，恢复所属窗口后有效 PNG 和真实回归 |
| js-dialog | 真实点击产生 alert；清 console/裁剪旧输出后仍观察当前阻塞，显式 handle_dialog，恢复后真实回归 |

默认 `npm run test:e2e` 包含上述 20 项；也可按名字单独运行。`E2E_ARTIFACT_ROOT` 可保存本次专项的私有文本证据，截图仍只由工具写入允许的系统临时目录，不因诊断目录选择而放宽 MCP roots。新增专项不暗中调用模型，不计入原 14 项真实 Agent 校准。

失败前保存可用诊断/本地证据，清理本次进程与数据。测试驱动调用官方 CLI 并读取 `/json/list` 就绪元数据，不实现 Inspector/CDP/WebSocket 调试协议，不能用于“补”实际 Agent 的终端能力。

## 验证边界

`verification.mjs` 校验真实记录与独立事实，并配套拒绝错 PID/page、旧运行、旧 UI、伪点击、重复写入、未观察 main 状态等负向。
某些夹具对内部 invoke map 的检查是**当前运行时特定的观察**，不是稳定 Electron API 承诺；通用 Skill 可采用项目源代码/配置与其他现成观察。

脚本通过不等于 Agent 通过。实际结果与未覆盖项见 [重构记录](../../docs/refactor-validation.md)。
