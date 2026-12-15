# 真实 Agent 验收

这一层必须用真实宿主的持久终端与原生 Chrome DevTools MCP，不能将脚本驱动或包测试当作 Agent 通过。
模型调用可能计费；普通单元测试和 CI 不暗中运行。

## 目前的自动入口

```text
node examples/host-e2e/smoke.mjs codex <installed-codex-executable>
```

另需设置已授权、已安装的 `CHROME_DEVTOOLS_CLI_ENTRY`；测试使用同目录的 MCP entry，不下载工具、不改用户全局配置。
该独立 CLI 自动入口只运行 healthy：真实 main PID/窗口、真实添加、搜索、结果观察与独立任务文件。自动入口只覆盖单窗口 healthy；同 URL 多窗口（同名同址）不在自动入口覆盖范围，需靠 [advanced-evals.json](advanced-evals.json) 的人工校准 rubric 或后续窗口身份标记处理。完整的应用内人工校准矩阵见 [evals.json](evals.json)，不能用通用“连接成功”代替任何场景。

### DSH headless 自动入口

```text
node examples/host-e2e/dsh-smoke.mjs [--dsh <DeepSeek Harness.exe>] [--model-patch <overlay.yml>]
```

- 默认 DSH 可执行取 `DSH_NODE_EXECUTABLE`，也可用 `--dsh` 指定；`CHROME_DEVTOOLS_CLI_ENTRY` 必需，MCP entry 使用同目录 `chrome-devtools-mcp.js`。
- 入口经 Electron 的 Node 运行时启动 `resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js`，临时叠加结构 patch（终端工具与 Chrome DevTools MCP）后运行 `--profile headless --permission-mode danger-full-access --approval-policy never --json -`，任务由 stdin 传入。
- 模型前提：本机 headless profile 已配置可用模型与环境凭据，或用 `--model-patch <path>` / `DSH_E2E_MODEL_PATCH` 叠加本地模型 overlay；headless 默认禁用托管凭据且默认模型为 deepseek-official，未配置时可能认证失败。个人 overlay/凭据 patch 不应提交到仓库。
- 只运行 healthy 单场景真实 Agent：临时项目目录复制仓库 Skill，启动隔离 `APP_DATA_DIR` 的真实 Electron 夹具，读取真实 main PID/窗口后关闭驱动 probe，再由真实 DSH headless Agent 通过持久终端工具（`terminal_open`/`terminal_send`/`terminal_read`）的官方 Node CLI 与 Chrome DevTools MCP（`mcp__chrome-devtools__<raw>`）完成真实 UI 添加/搜索，并核对独立 `tasks.json`。事件只从同一 terminal_open 会话的 terminal_send 启动官方 CLI 识别持久会话，查询与后续 read 输出按同一终端和 send 边界归属；一次性 `pwsh`/`bash` 命令与全部 terminal_send 文本同样纳入隐藏客户端/自写脚本检查。缺失/悬空/截断工具结果、批量 query+`.exit`、旧/其它终端输出、错误或不完整 final 均拒绝通过；模型文字 PASS 或退出码 0 不构成通过。
- `danger-full-access` + `never` 仅用于隔离测试夹具（Windows 下 workspace-write 的 ACL 授权曾失败），不代表通用默认权限；不修改用户全局 DSH profile/配置。
- 每场景上限 300 秒；stdout 事件日志超过 1MB 或 stderr 超过 20KB 尾部审计上限即拒绝通过并只保留诊断尾部。清理只停止本次夹具进程树与本次 DSH；识别事件中的 session id 后只删除 `DSH_HOME/sessions` 根内名称为该 session id 的目录（校验解析路径在 sessions 根内）。失败时保留临时目录中的事件/stderr/结构 patch/提示词并报告位置；成功时删除临时目录；清理失败单列且不覆盖原错误，不杀其它 Electron/DSH 进程。
- 本入口只证明 DSH headless 真实 Agent 对 healthy 单场景的自动化宿主验收，不证明 Claude Code 或其它模型/宿主，也不替代应用内人工校准矩阵。

**Codex 自动入口的当前限制**：自动入口不再使用 `--ephemeral`，而是把 `CODEX_HOME` 隔离到独立的临时目录；宿主退出后从 `CODEX_HOME/sessions` 下定位本次 session 的 `rollout-*.jsonl`，逐行 `JSON.parse` 后经 `eventsFromCodexRollout` 还原 `exec_command`/`write_stdin` 会话边界，再配合 trace 中的 MCP 流量与独立任务文件执行 `verifyHealthyHost`。`codex exec --json` 的 item 事件流只用于取得本次 `thread_id`，不直接作为会话证据。若找不到本次 rollout、文件名与会话不一致或记录不是 `{ timestamp, payload }` 形态，入口明确报告缺少前提并以非零退出，不会产生 `PASS`。该路径依赖 Codex CLI 实际写出该格式的 rollout 记录；这一前提尚未在真实宿主运行中验证（应用内校准同此证据来源）。

该 CLI 自动入口每场景上限 300 秒，隔离 Skill 副本/数据与临时配置。应用内人工校准另用有上限的实例监督器，并记录实际耗时；不能借重建实例绕过任务总预算。只读 wiretap 转发真实提供方字节，记录 MCP 请求/响应，**不实现协议服务/客户端**。
Node CLI 的证据来自宿主命令流，而不是模型最终文字；还核对实际应用数据。PID 证据必须绑定宿主报告的运行中会话：`exec_command` 输出含 `Process running with session ID <id>`，再由同一 `session_id` 的 `write_stdin` 建立输入/输出边界（`nodeCliCalls`）；只有 `command_execution` 文本、没有 `exec_command`/`write_stdin` 会话记录的事件流无法通过 PID 检查。只有命令文本加完整文本 transcript、没有会话边界的记录（包括命令里回显 `node inspect`/`debug>` 的伪造输出）不再作为通过证据。没有原生终端/工具的宿主应报告 BLOCKED，不能隐藏客户端或关闭约束。

启动异常或超时也保存诊断并尝试所有本次清理。宿主事件超过内存审计上限时只保留诊断尾部并拒绝通过，不能从截断记录中挑选成功证据。wiretap 按流解码 UTF-8，不改转发字节；每个转发进程记录独立 `traceSessionId`，响应 ID 只关联该来源当前顺序中的请求。旧无标记日志只在已确认单一提供方流时使用；不能把多个旧来源直接合成一条流。

本轮独立 Codex CLI 的 runtime provisioning service 不可用，healthy 没有完成，**没有计为通过**。经用户授权已改用应用内隔离测试聊天与临时项目级 MCP；这不是关闭约束或给 CLI 搭替代环境。实际结果以验收记录为准。

## 应用内校准与离线证据

创建聊天和临时配置先取得明确授权；验收后移除本次配置，停止自己的应用/测试工具，不改全局或已有配置。案例沿用自身开发入口；源码生效测试只修改隔离副本，共享依赖链接先 unlink 再清理。

`scenarios.mjs` 的 `eventsFromCodexRollout` / `callsFromCodexRollout` 只读取已有原生工具记录，不运行协议、不调用模型、不复制图片或猜测工具成功。持久 stdin 必须归属真实启动的 Node CLI session，输入与输出边界分别保留，不能把另一终端或另一条求值的 PID 输出算入。只有宿主报告运行中会话的官方 CLI 命令才建立 `nodeCliCalls`，无会话的只读文本 transcript 一律不放行。官方 CLI 判定是结构化的：语句首 token（跳过前导 `&`）的 basename 必须是 `node`/`node.exe` 且第一个非 flag 参数为 `inspect`；或 `Start-Process` 的 `-FilePath` 来自 `Get-Command node` 解析的 node 路径且 `-ArgumentList` 首个元素为 `inspect`。仅出现在引号或内联代码里的 `node inspect` 文本（如 `node -e "console.log('node inspect 127.0.0.1:9229')"`、`pwsh -Command "... node inspect ..."`）以及 `Write-Output`/`echo` 等输出命令开头的回显语句只是数据，不算 CLI 调用。

healthy 可用真实命令记录、实际 MCP 流量和独立任务文件执行 `verifyHealthyHost`。其余诊断/恢复按 [校准 rubric](evals.json) 同时审核原生工具记录、调用两侧与独立应用事实。rubric 文件存在、单元测试通过或模型说 PASS 都不是实际校准通过；未运行的入口仍要明确列出。

故障夹具的业务 FAIL 可以是正确诊断的 Skill 验收通过，须保留两层结论。截图 roots 拒绝时可以使用提供方内联能力，不能绕过目录权限。

### 首次接入体验验收

使用独立宿主配置和公开示例，不删除真实用户的已加载工具。用户提示只描述项目与要验证的行为，不提供 Node 路径、MCP 入口或端口。在已有包但没注册、包与注册都缺两种条件下分别观察：Agent 是否主动查现有入口；是否把实际需要的变更一次说明并在授权后执行；需要宿主加载时是否只请求一次，并能凭续接句重新核对实例、用原生 MCP 拿到正确页面快照。记录用户手填字段数、配置确认轮数和重载次数；已有注册的跨项目复用不计为首次接入通过。两种条件尚需实测，不在自动入口中执行。

### 保留负向夹具

`ipc-channel`、`missing-field`、`stale-add`、`damaged-data`、`main-window`、`preload`、`silent-send` 是有意制造的故障。不要为了业务全绿而修掉它们，或在诊断案例里修源码／存储。需要同时记录应用行为和 Skill 是否完成诊断；正常案例与故障案例分别核验。

### 查询结束与超时取证

- 官方 Node CLI 每次单独发送一条查询。等待**同一终端中该查询的实际返回值及随后出现的新 `debug>`**，再发送下一条或 `.exit`；不能把 `exec(...)` 与 `.exit` 放进同一次 stdin 写入。已有 prompt、命令回显或退出码 0 都不是查询结果。
- 当前自动 PID 检查接受文档中的 `exec('process.pid')` 或 `JSON.stringify({pid:process.pid})`（可带 `electron:process.versions.electron`）；其他表达式不自行执行或猜测含义，应另行复核。结果可通过后续无输入轮询取得，但缺新 prompt、批量 stdin、多个歧义返回值或后续其他查询不能补成通过。没有宿主会话边界的完整旧 transcript 不再按相邻 prompt 核对通过。
- 自写客户端/旧服务门禁区分两类提示：已知形态（`new WebSocket`、`chrome-remote-interface`、`mcp-debugger`、`runtime/launch`）报“hidden client/old service”；脚本执行启发式报“执行脚本文件（可能是自写客户端，需人工复核）”。后者会拒绝的语句范围是：解释器 `node`/`python`/`python3`/`py`/`deno`/`bun`（含 `.exe`）位于语句开头（可带前导 `&`），跳过 flag 与 `run`/`x` 子命令后的第一个非 flag 参数以 `.mjs`/`.cjs`/`.js`/`.mts`/`.cts`/`.ts`/`.jsx`/`.tsx`/`.py` 结尾；官方 `node inspect` 的第一个非 flag 参数是 `inspect` 而不是脚本文件，不会触发该规则。内联 `-e`/`-p`/`-c` 代码（含其代码参数）、`-m` 模块、`npx`、`Start-Process` 间接启动、引号/内联字符串中的文本不在该启发式识别范围；被拒绝也不等于已证明是自写客户端，该启发式不构成“未使用任何自写客户端”的完整证明，仍须人工复核原生记录。
- 超时后保留“未取得返回值”；不把旧 PID、状态文件或另一个查询的结果冒充这次查询成功。若另有足够证据，可使用那些证据并明确此次查询的缺口。
- MCP 超时分别记录宿主错误、当前窗口状态、提供方日志、该请求的取消通知和是否取得响应。取消通知只证明停止等待被请求／接收，不证明底层 Chrome 操作已停止。不要直接增大超时、循环 reload 或把截图超时归为应用故障。
- wiretap 的 `observedAt` 是本转发进程解析到完整记录时的 UTC 观察时间，不是目标执行起止时间，也不能直接证明跨工具因果。旧日志没有这个字段时不能补造时间；可以交叉核对原生记录及提供方日志。

2026-12-06 的隐藏截图与查询退出复核、已确认事实及剩余缺口见 [后续记录](../../docs/runtime-acceptance-follow-up.md)。该记录不把未复验的新版验收提示词算作真实 Agent 通过。

## 闭环补充专项

[advanced-evals.json](advanced-evals.json) 单列 utility 重启、同名窗口、frame/webview、窗口可见性、JS 对话框与前提缺失七项评价标准：`prerequisite-missing` 要求缺少必要工具/端点/权限/保护/源码时明确 BLOCKED，不猜应用缺陷，不擅自安装/注册或激活端口，不以替代路线回填 PASS，并说明已成立的静态结论与未验证项。它们不改变原 [evals.json](evals.json) 的 14 项历史结果。

案例的 20 项官方工具脚本回归只证明组合能力；新增 rubric 存在也不等于新增 Agent 已通过。补充原生宿主校准须单独授权，执行者不读取参考驱动或预期答案；评价者审核真实原生记录和独立事实，结果逐项记录到闭环文档。

## 无模型的参考检查

```text
node examples/host-e2e/reference.mjs healthy utility
```

它调用 [真实案例](../vue-vite-app/README.md) 的官方 CLI 回归，只证明提供方/夹具/断言，不证明 Agent 自主行为。
配套负向测试拒绝错 PID/page、旧运行/UI、伪点击、重复写入与未观察 main 状态；最终验收见 [记录](../../docs/refactor-validation.md)。

宿主事件/工具流可能含本机路径与模型响应，只本地保留必要诊断，发布前脱敏。进程退出码 0、模型说 PASS、MCP 初始化成功都不足以通过。
