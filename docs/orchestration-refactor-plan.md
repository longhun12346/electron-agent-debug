# 纯编排 Skill 重构规划与 Node 接入路线

> 状态（2026-12-05 当时）：**已按官方 Node CLI + Chrome DevTools MCP 完成本次 Windows 本地重构与验收，当时未发布**；调研核验：2026-12-04；PoC 与重构：2026-12-05。后续合并、发布与平台同步见 [refactor-closure.md](refactor-closure.md)。
>
> 本文保留初始调研与分阶段计划。3.0 需求/Skill/打包链路已迁移，旧自有服务已在相关新路径通过后删除；旧自有服务方向不再是目标契约。
> 当前契约见 [requirements.md](requirements.md)、[architecture.md](architecture.md) 和 [SKILL.md](../skill/electron-runtime-debug/SKILL.md)，完成情况以 [refactor-validation.md](refactor-validation.md) 为准。下文的候选、待决定项和 PoC 阶段源码指当时版本，不覆盖最终选型或继承未验证能力。
> 完整闭环另见 [refactor-closure.md](refactor-closure.md)：原 14 项通过不代表 §6.1 全部专项、合并与发布已经完成。
> [plan.md](plan.md) 保留为历史方案，不覆盖。

## 1. 本轮范围与结论

- 本地规划分支：`codex/orchestration-refactor-plan`。
- 分支基线：`8d4f37664fe841f6ac4691e62cd25d6ba051cdab`；继承的既有未提交修复不属于本次规划改动。
- 2026-12-04 规划轮只建分支、核查资料、编写规划；2026-12-05 经授权执行了隔离 PoC，见第 10 节，随后获授权实施纯编排重构。规划/验收阶段未提交、推送或发布；后续分支提交、推送和 Draft PR 已授权，发布仍需单独授权。当前进度见验收记录。

**推荐方向：本项目维护 Electron 专属编排与验收指南，不再维护生产用 Node Inspector / CDP / DAP 客户端。**

但不应先决定“必须使用 js-debug”，再围绕这个答案筛选工具。真正需要的是 Agent 能用现成入口观察真实 Electron，并完成可信的回归。DAP 与直接 Inspector 都可参与比较。

建议对照三个入口：

1. `@debugmcp/mcp-debugger@0.27.0`：js-debug 路线的基线 PoC。
2. `@jaenster/node-debugger-mcp@0.3.2`：专用 Inspector 路线的对照 PoC，先限定单流读取和短同步求值。
3. 官方 `node inspect`：具有持久交互终端的宿主中，作为“官方优先、最少额外依赖”的条件路线。

初始调研没有本项目实测；2026-12-05 的首轮能力子集结果见第 10 节。**不宣布其中任何一个全面更优，也不把候选版本写成已支持的生产依赖**。

## 2. 从项目目标重新划定边界

### 2.1 必须保留的用户价值

1. **观察正确应用**：使用项目自己的启动入口，不绕成裸 Node、另起 Chrome 或另一份 Electron 实例。
2. **联合定位**：main、renderer、preload / contextBridge / IPC、utility 按实际调用链协作；不只看一侧猜另一侧。
3. **定位与验收分离**：断点和暂停可以帮助定位，但随后必须恢复运行，用真实 UI 或项目回归确认修改有效。
4. **证据属于本次操作**：排除历史日志、错误窗口、旧进程、重启前会话和失效对象引用。
5. **缺前提不归因于业务**：缺工具、权限、调试端口、源码、符号或必要观察时报告 `BLOCKED`。
6. **原生问题有升级路径**：继续使用已有外部原生调试器与匹配源码、符号；不把 JS 调试器当成 native 调试替代品。

### 2.2 可以放弃的旧实现契约

以下是实现选择，不是新的选型门槛：

- 兼容现有十个 `electron_*` 工具的名字、参数和结果形状。
- 跨工具统一 `seq`、`afterSeq`、`beforeAttach`，以及批处理参数引用。
- 自动包装所有 IPC handler / send / invoke。
- 自建 renderer 点击、输入、AX tree、截图和 target 恢复。
- 自有运行文件、协议客户端、事件缓存和“单 MCP 提供全部能力”。

放弃统一序号不等于放弃证据可靠性；放弃 IPC 包装不等于允许只看前端成功提示就证明完整调用链。

### 2.3 不可用 Skill 文本冒充的强保护

现实现对回环 endpoint、discovery 返回地址、求值许可、结果大小等有代码级约束。迁移后应逐项审核实际由谁提供：

| 边界 | 纯编排阶段的要求 |
| --- | --- |
| endpoint / 权限 | 指引只连接授权的本地开发对象；确认下游是否强制回环。仅有指引不能声称工具阻止远程连接 |
| 禁用求值与状态修改 | 需要硬禁用的宿主，必须由下游或宿主权限机制实际限制；“Agent 不调用”不是同等能力 |
| 超时 | 区分 MCP / DAP 请求截止、目标表达式执行截止、Promise 等待及 native 阻塞；请求返回超时不证明目标已停止 |
| 结果与日志 | 核对输出上限、分页、截断、丢失提示和历史重放；单次少读不能替代工具的硬限额 |
| 敏感信息 | 仅收集必要数据，报告脱敏，不接生产凭据；下游自动脱敏只是补充，不是全面保证 |
| 进程所有权 | 默认 attach；不得未经同意重启、杀死、修改用户应用，或安装会影响后续子进程的调试逻辑 |
| 外部通信 | 审核遥测、更新检查、CrUX 等访问；禁用方式与宿主策略一并验证，不默认外部工具纯离线 |

现实现 `src/evaluate.ts` 会传 `Runtime.evaluate.timeout`、`awaitPromise` 并限制返回结果；这也不等于所有异步副作用或 native 调用都能取消。迁移对比以实际保护和可验证行为为准，不夸大旧实现。

如选定工具无法提供必须保留的强保护，只有两种合法结论：换工具；或经明确决定缩小适用范围、修订公开承诺。不能临时加一个自写协议代理，再称“纯编排”。

## 3. 目标架构与职责

```text
Agent / 宿主
  ├─ 项目既有终端与启动入口：进程、stdout、退出状态、构建与业务测试
  ├─ Electron 编排 Skill：范围判断、对象绑定、诊断、恢复、回归、证据与结论
  ├─ 一个 Node 提供方：main / utility Inspector、断点、栈、求值、输出
  │    └─ 现成 MCP + js-debug，或现成 Inspector MCP，或官方交互 CLI
  ├─ Chrome DevTools MCP：既有 Electron renderer 的页面诊断与真实输入
  └─ 按需外部 native 调试器：源码、符号、原生断点和构建部署
```

- 默认一个 Node 提供方，允许它管理 main 与 utility 的多个显式会话。
- 不让多种 Node 后端同时控制同一个 PID；renderer 页面也不并发混用不同输入或调试控制者。
- main 的 Node endpoint 与 renderer 的浏览器 CDP endpoint 分开记录，不能互换。
- Skill 只声明必要能力与选定配置的操作流程，不实现“通用适配层”来统一工具形状。
- 可以保留案例应用、验收脚本、Agent 行为测试和证据报告模板；它们不能成为生产诊断必经的隐形 MCP。
- 第三方调试器自行维护通用调试 Skill；本项目补充 Electron 特有边界，不复制整本通用断点教程。

### 3.1 renderer 采用 Chrome DevTools MCP 的前提

上游正式支持 Chrome / Chrome for Testing，其他 Chromium 实现不保证兼容。Electron 接入必须作为本项目的组合验证，不能借用“Google 官方工具”宣称 Electron 已被官方支持。

PoC 必须配置为连接既有 Electron 浏览器 endpoint，禁止沿用会自动启动 Chrome 的默认行为。验收至少覆盖：

- 页面日志、异常、求值、快照、截图、真实点击与输入。
- 多窗口重名、DevTools 窗口、窗口销毁重建、HMR / reload 和 renderer 崩溃。
- preload 的隔离上下文与 contextBridge：页面世界观察到 API 不证明 preload 内部状态已正确；必要时结合项目源码、输出和另一侧证据。
- 需要 webview / 子 frame 的具体场景单独验收，不默认等同于普通 page。
- 原生对话框仍可人工操作；不能用浏览器 JS dialog 工具假装覆盖 Electron 原生文件对话框。

上游也提供现成 CLI，可作为宿主侧备选入口；MCP 与 CLI 的发布一致性、会话持久化和 Electron 接入均需验证。本轮不扩展为新的自写 CLI 驱动。

## 4. Node 路线深入比较

### 4.1 评估顺序

按以下顺序筛选，而非按星数、工具数量或“官方”标签直接排序：

1. 接管项目实际启动的 Electron，而非必须换一种启动方式。
2. main / utility 会话明确、结果可定向、连接退出不伤应用。
3. 运行时观察与定位能力满足场景；暂停后可恢复并完成真实回归。
4. 求值、历史日志、分页和输出上限的行为可解释、可验证。
5. 宿主可直接使用，不需要本项目补协议桥、fork 或 expect 驱动。
6. 上游维护成本、依赖体积、宿主配置成本和 Agent 调用成本可接受。

### 4.2 候选矩阵

下表保存初始文档 / 源码比较，**不是整体兼容性承诺**；后续首轮实测及对选型的影响见第 10 节。

| 路线 | 优势与适用条件 | 核心缺口 / 风险 | 建议 |
| --- | --- | --- | --- |
| `@debugmcp/mcp-debugger@0.27.0` | 无 IDE；微软 js-debug 底座；显式 sessionId、attach、源码调试、子会话；`get_output` 是普通工具且支持增量分页 | 第三方 MCP；Node ≥22；调试器依赖与工具面较大；请求超时不等于目标取消；Electron utility 未验证 | 基线 PoC，优先已有 Inspector endpoint |
| `@jaenster/node-debugger-mcp@0.3.2` | 专用 Node Inspector；运行中 / 暂停帧求值；多会话；单流增量输出；Node ≥20 | 无公开 awaitPromise / 目标执行 timeout；混流 cursor 风险；Electron 与发布包行为未实测 | 对照 PoC，先 console-only、短同步求值 |
| 官方交互式 `node inspect host:port` | Node 官方发行工具；无需新增 Node MCP；可接已有 endpoint | 需要宿主持久 stdin；文本结果与会话定向成本；源位置、输出与恢复需验收 | 官方优先的宿主限定路线，不默认全宿主支持 |
| 微软 `DebugMCP` + VS Code js-debug | 官方维护仓库、内置调试器与 IDE 观察界面 | IDE / 工作区依赖；当前 evaluate 包装要求暂停帧；多会话定向需专门验收 | VS Code 专用路线，不作为跨宿主默认 |
| 微软 `DebugMCP` 独立 CLI + js-debug | 官方现成 CLI，无 IDE；接显式配置的 DAP adapter | 当前 CLI 直接支持 stdio adapter，js-debug 官方独立入口为 socket 服务；反向子会话也需宿主支持 | 尚未形成开箱组合；不自行写桥补齐 |
| `inspector-mcp@1.0.0` | 多会话、source maps、console buffer、重连；Node ≥18 | evaluate 在源码中要求暂停；以 host:port 标识会话，重启后的历史边界需验证；发行包与 main 一致性未确认 | 暂作后备 |

**js-debug 是微软维护的 DAP 调试器，不是一个可直接供 Agent 调用的 MCP。** 不能把“底层官方”与“整个 MCP 入口官方”混为一谈；也不能因微软 MCP 包装要求暂停，就推断 js-debug 协议本身只能暂停求值。

### 4.3 基线：现成 MCP + js-debug

核验 npm `0.27.0`，MIT，Node ≥22；上游说明使用 js-debug `v1.140.0`。按 npm `gitHead` 读取工具文档，并复用同日对会话 handler、JavaScript adapter、反向子会话管理器的源码核查。

有利于本项目的能力：

- `sessionId` 定向，适合分开连接 main 和 utility。
- attach 支持 `stopOnEntry:false`，指引明确禁止在需要真实 UI 回归时默认停住应用。
- `get_output(sessionId, since, limit)` 提供 `nextSince`、`hasMore`；默认 100、最大 1000。可读日志点输出，不必自动包装所有 IPC。
- js-debug 的 source maps、断点与栈能力可用于定位；不能把暂停帧观察当成业务验收。

需专门验证：

- attach 的子进程自动附加默认关闭。显式开启 `autoAttachChildProcesses` 会通过调试 bootloader / `NODE_OPTIONS` 影响后来启动的子进程；不是零副作用的发现动作。
- Node child / worker 支持不能直接推导出 Electron `utilityProcess` 全覆盖。优先验证 utility 自己的 Inspector endpoint 与显式会话，再考虑自动附加。
- 按 PID 激活 Inspector 可能留下监听端口；已存在 endpoint 时不要为方便再激活一遍。
- evaluate 超时、Promise、日志脱敏与截断、detach、异常退出、重启后会话均需在发布包上验证。

### 4.4 专用 Inspector MCP：可能更贴合，但存在具体缺口

`@jaenster/node-debugger-mcp@0.3.2` 的发布提交为 `b704d965ae092c9c2f145cc15457955e472f4d77`，MIT，Node ≥20。

- 会话存储为 Map；多会话时省略 ID 会拒绝，避免静默操作最后一个会话。
- `debug_eval` 在暂停时使用 call frame，运行时使用 `Runtime.evaluate`；支持 `returnByValue`，默认 false。
- 公开 schema 与执行路径没有相应 `awaitPromise`、目标执行 `timeout` 参数。不能当成现有求值保护的等价替代。
- attach 时关闭 CDP 不默认杀目标；只有要求 `kill:true` 且持有它启动的 child 时才发送终止信号。真实 Electron detach 仍待实测。
- CI 配置含 Ubuntu / macOS / Windows 与 Node 22 / 24，以及 attach、logpoints、source maps、worker smoke；本轮未核查各 CI run 成功状态。

**混流游标的源码风险：**

`src/util/ring-buffer.ts` 每个实例独立从 `nextSeq=1` 开始；`src/session.ts` 的 stdout、stderr、console 是三个实例；`src/tools/output.ts` 的 `stream:"all"` 用一个 sinceCursor 读取三流，再返回最大 cursor。

可检验的推演：stdout 到 100、console 到 1 后，组合 cursor 为 100；下一条 console 2 会被下一轮 sinceCursor 100 排除。**这是源码设计风险，本轮没有运行发布包复现。**

范围不能夸大：attach 的 console 与 exception 都写入同一个 console buffer，console-only 读取可规避上述混流问题；它不证明单流没有截断或重连问题。PoC 按流分别建立基线，禁止复用 `all` 的混合 cursor。

默认输出为 TOON，可选 JSON。若做 PoC，先固定 JSON 便于核验；不使用其会改用户级 MCP 配置并默认追踪 latest 的 `install` 子命令。

### 4.5 官方 Node CLI：重新纳入，而不是因“非 MCP”排除

截至核验日，官方发行索引中的最新稳定 / LTS 为 `v26.14.0`，发布日期 2026-11-30。该稳定 tag 的 debugger 文档支持交互式 `node inspect host:port`。

纯 Skill 可以编排现成交互 CLI。是否需要 MCP 取决于宿主，不是产品价值本身：

- 有持久交互 stdin、可区分终端会话且能可靠读取输出：值得做最小对照。
- 只有一次性 shell、无法维持交互会话：不能默认成立；不补一个自写 expect、DAP / CDP 驱动来掩盖差异。
- 官方 `node:inspector.Session` 是本进程 / Worker 到主线程的 API，不是现成远程 Agent 客户端；用它自写接入违背此次减负目标。

**稳定版 probe 模式目前只支持启动新进程。** 不能拿主线 / alpha 的能力当作稳定版 attach，也不能为了使用结构化 probe 绕开项目启动入口。

若未来稳定 probe 支持接管现有应用，可重评为更接近纯编排的路线；当前不作为“已找到更优官方替代”的结论。

### 4.6 暂不进入主 PoC 的候选

- `ScriptedAlchemy/devtools-debugger-mcp@0.0.1`：核到的公开入口启动 `node --inspect-brk=0 scriptPath`，不满足接管已有 Electron 的核心目标。
- `mohammed-almassri/mcp-debugger-node@0.2.2`：可 spawn 任意配置的 command / args，不限裸 Node；但未核到已有 Inspector attach 入口，reset 会停止后再启动。适合受控启动，不优先覆盖当前接管目标。
- `inspector-mcp@1.0.0`：npm 与 package 明确 MIT，不能因 GitHub license API 没识别而说“无许可证”；但暂停求值与发布一致性缺口尚未解决。

以上是不满足本项目当前优先级，不是对这些项目作全面质量评判。

## 5. 没有统一 seq 后如何建立可信证据

这部分是 Skill 的核心价值，不另建事件聚合服务：

1. 记录项目启动命令、进程所有权、当前 PID / endpoint、main / utility sessionId、renderer page 身份与选取依据。
2. 在每次操作前分别读取必要日志，记录各工具的 cursor / 消息 ID / 当前输出边界；各流各自保存，不跨流或跨工具比较数字大小。
3. 使用真实 UI 输入触发；若定位时暂停，先恢复，再重新建立操作基线。
4. 读取两侧新证据，关联实际业务对象、请求参数、返回值、调用位置与状态变化；优先业务本身已有的因果标记。
5. 时间戳只能辅助关联，不证明 happens-before。只有邻近日志、无错误或 attach 成功不足以判定。
6. main / utility 重启、renderer 重建 / reload 或工具重连后，检查身份与对象引用是否失效，再重建基线；不能沿用旧 cursor 声称观察了新进程。
7. 没有足够调用链证据时可以报告业务回归通过、根因尚未确认；若要求的行为本身无法观察，则 `BLOCKED`。

项目已有日志不足时，可用源码断点、日志点或经授权的项目侧定点观测，但只采集本次所需变量；不自动修改用户业务代码、不重新引入全量 IPC 包装。

## 6. 分阶段实施与验收门

| 阶段 | 产物与动作 | 通过条件 / 停止条件 |
| --- | --- | --- |
| P0：决策 | 确定第三方许可、首支持宿主 / 平台、必须保留的硬保护、依赖与 PoC 授权 | 决策明确；缺授权只阻塞相关安装 / 测试，不改配置试探 |
| P1：底层组合 PoC | 固定候选版本；隔离比较三条 Node 入口 + Chrome DevTools MCP；沿用项目启动方式 | main、renderer、utility 必要场景可完成；不得调用旧 electron_* 帮新路线补能力 |
| P2：编排 Skill | 重写接入、对象绑定、生命周期、定位→恢复→回归、证据、native 指引 | 只靠选定现成入口完成流程；没有隐藏协议代码；缺前提可正确退出 |
| P3：真实 Agent 验收 | 案例应用、真实宿主工具调用记录与结论；测试负向行为 | 用户任务能完成且错误归因、旧噪声、错窗口、暂停验收等伪通过均被拒绝 |
| P4：删除旧生产实现 | 移除 MCP / runtime / client 与专属测试、依赖、打包；同步 docs、插件、CI | P1–P3 先通过；保留案例与新验证 harness；包内不再暗带旧服务 |
| P5：不兼容迁移 | 说明能力 / 安全承诺 / 宿主要求变更、旧工具迁移与发布方案 | 不兼容说明完整；版本、提交、推送、发布各按授权执行 |

旧实现保留到新路线相关端到端通过。规划不要求用统一 API 同时上线，也不以可并行共存为唯一替换条件。

### 6.1 真实场景清单

| 场景 | 要证明什么 |
| --- | --- |
| main 启动 / 窗口失败 | 启动输出与退出原因、正确 main、BrowserWindow 生命周期；只看 renderer 不够 |
| renderer 运行时异常 | 操作后异常与实际页面结果；截图不是单独的根因证据 |
| preload / contextBridge 失败 | API、调用位置、相关输出与另一侧结果；区分页面世界和隔离世界 |
| IPC handler 抛错 / 返回值不符 | 同一真实操作的两侧新证据、参数 / 返回与业务状态 |
| IPC send 无监听 | 正确 channel 与订阅源码 / 运行时证据；没有 console error 不等于成功 |
| utility 失败 / 退出 / 重启 | 正确 service / PID / session，运行时或退出证据；另一个 Node 会话不能代替 |
| 多窗口 / DevTools / webview | 显式选取、歧义拒绝、目标变更后重选；不默认第一个页面 |
| HMR / preload reload / main restart | 恢复后新身份、新基线；旧对象、旧日志不能通过 |
| 崩溃与旧噪声 | 崩溃后恢复和退出状态明确；回放历史不能当本次异常 |
| 暂停后回归 | 恢复执行、重建基线、真实 UI 与业务检查通过，不以暂停求值代替 |
| detach / 工具退出 | 不误杀用户应用；检查遗留 pause、Inspector 与子进程启动影响 |
| 缺端口 / 权限 / 工具 / 保护 | 正确 BLOCKED；负向用例必须在错误放行时失败 |
| native 按需 | 源码 / 符号匹配、外部调试器授权、恢复后验证；跨语言不只读 JS 下结论 |

### 6.2 验证职责与成本

- P1 区分：工具本身 smoke、真实 Electron 组合、真实 Agent 行为；三层不能互相冒充。
- 正向任务与伪证据负向任务成对；不把“工具调用成功”写成“Agent 完成任务”。
- 使用案例当前已有场景作基线，但现有断言依赖 `electron_*` / seq，必须重写为新路线真实证据与业务行为，不能只是替换工具名字。
- 固定版本记录、工具调用数、配置步骤、输出量与重复尝试次数。比较整体依赖与维护成本，不只比较本仓库删掉多少代码。
- 每个平台的 passed / failed / skipped / 未运行分开报告；只有实测组合可进入兼容性描述。

## 7. Go / No-Go 与待决定事项

**Go：**

- 核心任务可由现成 Node 入口、Chrome DevTools MCP 与项目既有命令完成。
- 不绕开真实应用；main / utility 与 renderer 对象正确；定位后真实回归可完成。
- 必要保护有实际承担者；证据可拒绝伪通过；上游配置与依赖成本可接受。

**No-Go：**

- 必须维护 fork、自写 MCP / DAP / CDP 代理或交互驱动才能完成核心任务。
- 为工具限制不得不换启动对象、自动杀用户进程、持续注入全量 IPC。
- 把下游缺失的硬保护变成口头指引，仍保留原强保证。
- 错会话、旧日志、暂停求值能让验收通过，或 utility 等核心场景只能猜测。

P0 需要用户决定：

1. 是否接受第三方 Node MCP；如只接受官方，是否接受首版限定持久终端或 VS Code。
2. 首先支持哪些 Agent 宿主、平台与 Electron 范围；不默认一次覆盖所有现有描述。
3. 哪些代码级保护必须原样保留，哪些可以明确缩小或改为宿主前提。
4. 是否授权固定版本依赖、临时本地调试端口 / 服务、MCP 配置范围及真实 Agent 测试额度。

## 8. 证据来源与核验范围

本节保存 **2026-12-04** 调研轮的证据范围：当轮只读 npm 元数据、官方文档与上游源码，没有安装候选包或运行新组合。2026-12-05 的发布包实测另见第 10 节。
网页检索入口未返回内容，必要项改由限时只读 HTTP 获取；同日已读源码证据按其范围复用，未为流程重新检索全部文件。

| 来源 | 固定点 / 路径 | 支持的结论与限制 |
| --- | --- | --- |
| 本项目 | requirements 0–3；现 SKILL；src/evaluate.ts；host 场景、CI、打包入口 | 产品目标、现有硬保护、待迁移断言；不证明新架构 |
| [js-debug](https://github.com/microsoft/vscode-js-debug) | 官方 README、独立服务说明 | DAP 底座、源码调试与 child / worker；不直接提供 Agent MCP，不证明 Electron utility |
| [debugmcp npm](https://www.npmjs.com/package/@debugmcp/mcp-debugger) | 0.27.0；gitHead `07513eb7a1787a41edd0fc4ad13195bc4e59645c` | 发布版本、MIT、Node ≥22；本轮未执行发布包 |
| [debugmcp 工具文档](https://github.com/debugmcp/mcp-debugger/blob/07513eb7a1787a41edd0fc4ad13195bc4e59645c/docs/tool-reference.md) | attach、get_output、evaluate；复用 session-tools / child-session-manager / JavaScript adapter 源码 | 会话、输出、暂停与子进程 opt-in；请求截止不保证目标取消 |
| [专用 Node MCP](https://github.com/jaenster/node-debugger-mcp/tree/b704d965ae092c9c2f145cc15457955e472f4d77) | npm 0.3.2；src/session.ts、session-manager.ts、tools/inspection.ts、tools/output.ts、util/ring-buffer.ts | 求值与混流游标是发布提交源码结论；风险未运行复现 |
| [专用 Node MCP CI](https://github.com/jaenster/node-debugger-mcp/tree/b704d965ae092c9c2f145cc15457955e472f4d77/.github/workflows) | 平台与 smoke 定义 | 只核到 workflow 定义，未核 CI run 成功状态 |
| [Node 发行索引](https://nodejs.org/dist/index.json)、[稳定 debugger 文档](https://github.com/nodejs/node/blob/v26.14.0/doc/api/debugger.md) | v26.14.0；2026-11-30；交互 / probe | 官方入口与稳定版限制；不是本机工具版本或 Electron 实测 |
| [微软 DebugMCP](https://github.com/microsoft/DebugMCP) | main README；同日复用 evaluate 与 CLI adapter 接入源码核查 | 官方 IDE / 独立 CLI 两种入口，CLI stdio 限制；非发行包实测 |
| [inspector-mcp](https://github.com/AbianS/inspector-mcp) | npm 1.0.0；main 的 session-manager.ts、debug-session.ts | 多会话与 assertPaused；npm 无 gitHead，发布一致性待核 |
| [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) | npm 1.15.0；gitHead `73a2583e5c78860e73e3ec23f30a75463643a307`；main README | 正式支持范围、MCP / CLI、遥测；main 与发行功能一致性及 Electron 接入待 PoC |
| [devtools-debugger-mcp](https://github.com/ScriptedAlchemy/devtools-debugger-mcp/tree/55267685769595952c31fbf84f8b25596f58230c) | npm 0.0.1；src/index.ts | 启动入口不符合当前接管目标；非全面功能评价 |
| [mcp-debugger-node](https://github.com/mohammed-almassri/mcp-debugger-node/tree/8ac51d2322f9610d5bf87ccad7ba3fbc2742fb4d) | npm 0.2.2；启动 / reset 路径 | 可配置启动 command，未核已有 Inspector attach；非全面功能评价 |

后续选定版本改变时，重核受影响契约并重跑相关组合；不沿用 main 分支能力去承诺固定发布包。

## 9. P0 准备检查与首轮 PoC 范围

> 实施前检查日期：2026-12-05。以下保存当时源码/依赖的只读记录，不是当前脚本行为、工具 smoke 或 Electron 组合验收。
> 本节继续规划，不改变第 7 节的待决定事项，也不授权安装、开端口、注册 MCP 或削弱现有保护。

### 9.1 已确认的本地前提与复用边界

- 当前分支仍是规划分支，既有未提交修复保留。
- 案例的 Electron 可执行文件、electron-vite 启动入口及文档测试入口已存在，不需要为准备工作更换 Node 或重新安装案例依赖。
- 准备检查时，三个候选 MCP 与独立 MCP SDK client 在本项目依赖解析中均未找到；随后经授权隔离安装并实测，见第 10 节。“当时未安装”不是功能失败。
- 案例已有 `APP_DATA_DIR` 隔离测试数据；PoC 只写临时数据，不接真实用户 profile。
- 案例 `package.json` 的开发入口是 `electron-vite dev`，README 已给出 inspect / remoteDebuggingPort 参数；新 PoC 不改入口、不另写替代应用。
- 可以复用 `examples/vue-vite-app/support.mjs` 的 `startApp` 启动部分，但不能用 `withSession` 的旧工具包装。
- 不直接复用 `examples/host-e2e/app-launch.mjs`：它会在交给宿主之前经 `runBefore` 调用旧 MCP 做页面等待与场景准备。新路线必须用选定提供方完成这些动作。

### 9.2 utility 是独立验收门，不能被启动参数掩盖

已读调用两侧：

- `examples/vue-vite-app/src/main/index.ts` 的 `utilityProcess.fork` 只传入 `--inspect-port`，源码与 README 都明确它只选端口。
- `examples/vue-vite-app/src/main/indexer.ts` 不主动打开 Inspector；业务经 `process.parentPort` 交换索引和搜索消息。
- 旧 `src/utility.ts` 会先查询进程 / 监听端口，必要时通过 main 调用 `process._debugProcess(pid)` 激活，然后重新 discovery。

因此首轮必须覆盖两个不同前提：

1. **已有 utility Inspector endpoint**：提供方能定向 attach、识别 PID、读索引状态并与 main / renderer 的搜索回归关联。
2. **utility 默认无 Inspector**：验证提供方现成的 PID 接入 / 激活入口及其 Windows 行为；若需要其他激活动作，显式记录副作用和授权，不能偷用旧 MCP。

旧实现中的内部 `_debugProcess` 路径只是定位线索，不是新路线的官方兼容性保证，也不意味着应复制旧 discovery / 端口扫描代码。
如果只有启动前改业务配置才可连，必须说明它不覆盖“接管默认运行中的 utility”，不能将第一种前提的成功报告成完整覆盖。

### 9.3 建议的首轮范围与顺序

首轮限定 **Windows、本地开发模式、当前案例、当前终端宿主**。这只是降低 PoC 成本，不修改正式兼容性描述；其他平台与宿主另作验证。

| 顺序 | 检查 | 验收点 |
| --- | --- | --- |
| 1 | 官方交互 CLI 接 main | 使用已有 Node；读取实际 PID 与应用状态、暂停 / 恢复、退出调试器后应用仍运行；不能补自写交互驱动 |
| 2 | 两个候选 Node MCP 分别接 main | 每次只用一个提供方；显式 session；短同步求值、输出基线、日志点 / 断点及 detach |
| 3 | utility 默认关闭 / 已激活两个前提 | 提供方自行完成所需接入；确认 service / PID；主进程与 utility 会话不串线 |
| 4 | Chrome DevTools MCP 接既有 renderer | 不能启动 Chrome；快照后真实输入添加任务、搜索经 utility 返回，并检查任务文件 / 页面状态 |
| 5 | 恢复与负向 | detach 不杀应用、旧 cursor 不冒充新证据、错窗口 / 错进程拒绝、暂停不作为回归通过 |

每步有 deadline 与仅针对本次进程的清理记录。严重隔离 / 所有权问题立即停止该候选；普通失败先保留输出再按证据排查，不反复安装 / 换参数试错。

### 9.4 进入执行前的授权范围

建议单独授权以下 **PoC** 范围，不扩大为生产重构：

- 在仓库忽略的临时目录安装第 1 节列出的两个 Node MCP 与 `chrome-devtools-mcp@1.15.0`，固定版本，不修改生产 package / lockfile 或全局配置。
- 启动本案例的开发入口，使用临时本地调试端口、独立测试数据；调试端口可执行目标代码，不能暴露到网络，也不能连接真实凭据。
- 候选服务按临时 stdio 进程运行，不注册用户级 MCP。若需要现成 SDK client 或宿主接入变更，先说明具体依赖 / 范围再授权，不自行实现协议客户端。
- 只关闭本次启动且身份已核对的服务 / 案例进程，清理本次临时产物；不动用户已有 Electron 或其他会话。
- 保留必要的脱敏结果到规划 / PoC 报告。仅通过 SDK harness 的工具测试不算真实 Agent 验收；实际宿主工具不可见时，P3 明确未运行。

## 10. 首轮 PoC 阶段结果（历史）

2026-12-05 用户授权第 9.4 节限定的隔离安装与本地案例测试；没有授权生产重构、全局 MCP 配置或提交/推送。
详细结果见 [orchestration-poc-report.md](orchestration-poc-report.md)。

承重结论：

- 没有调用旧 electron_*，完成了两个 Node MCP 与 Chrome DevTools MCP 的核心正向组合；官方 CLI 的当前宿主持久交互也实测可用。
- **js-debug MCP 的运行中 evaluate 被发布包拒绝**；暂停/恢复路线可行，但不能作现有无暂停检查的直接替代。
- js-debug MCP 的 **PID+实际 port** 可从冷态激活并附加 Windows utility；PID-only 误查 9229。专用 Node MCP 则明确不支持 Windows PID 接入，需要已有 endpoint。
- Chrome 的快照、中文真实输入、搜索和截图通过基本检查；受控搜索框空字符串清空的一次失败观测，需要用真实快捷键处理并核对业务状态。
- TS source map 前提、宿主 roots、延迟暂停、结果形状与硬保护仍是实际边界；不能把局部成功扩大为全部兼容。

**撤回将 js-debug MCP 优先理解为“运行时检查直接替代”的建议**，保留它作为接管和源码定位候选。是否选择官方 CLI、该 MCP 或专用 Inspector MCP，按报告第 6 节的产品侧优先级决定。

首轮 PoC 结束时，P1 只完成子集，P3 与 P4 尚未启动；本节不代表后续已授权重构的当前状态。3.0 生效契约与实际进度以本文开头链接的需求和验收记录为准，跨平台等未验证能力不继承历史通过。

清理有独立阻碍：测试进程与三份案例数据已处理，但隔离安装目录和本次 6 个会话日志目录的清理命令被执行策略拦截，仍留存。只读清理名单已保存，不绕过策略，也不将部分清理写成全部完成。
