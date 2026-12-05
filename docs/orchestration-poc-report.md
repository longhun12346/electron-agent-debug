# 纯编排首轮 PoC 报告

> 本文记录重构前对照实验。3.0 当前实现与剩余验收见 [refactor-validation.md](refactor-validation.md)；下面的候选比较不表示现在仍同时采用多个 Node 提供方。

> 日期：2026-12-05；范围：Windows、本地 Electron 开发案例、当前交互终端。
> 状态：**完成首轮能力子集验证，不代表整体替换、跨平台或真实 Agent 验收通过**。
> 规划见 [orchestration-refactor-plan.md](orchestration-refactor-plan.md)。

## 1. 结论先行

1. **纯编排方向在核心正向任务上可行**：没有调用旧 `electron_*`，两种 Node MCP 均接入了真实 main 和已有 Inspector 的 utility，并与 Chrome DevTools MCP 配合完成真实中文输入、添加任务、索引更新、搜索与独立数据文件核对。
2. **不能直接把 js-debug MCP 作为现有运行中求值的等价替代**：发布包的 `evaluate_expression` 明确拒绝未暂停的会话。暂停后能读状态，恢复后能做回归；这是有状态影响和调用成本的工作流，不是无扰动检查。
3. **Windows utility 接入有明确差别**：js-debug MCP 同时提供 PID 与实际端口时，可从 Inspector 默认关闭的状态一次激活并附加；专用 Node MCP 的 PID 接入直接拒绝 Windows。
4. **官方 CLI 仍是有价值的条件路线**：当前终端能持久交互；main 的运行中求值、暂停/恢复、utility 求值和正常退出均可用。但 PID 接入默认查 9229，案例使用其他端口时需显式转接实际 endpoint。
5. **Chrome DevTools MCP 可以承载已验证的 renderer 基本能力**：快照、真实点击/输入、查询、截图均可用；空字符串清空 Vue 受控搜索框的一次观测不符合预期，使用真实快捷键清空后正常。不能将工具成功消息直接当成业务状态正确。

**保留 js-debug MCP 作为接管/源码定位候选，撤回将其优先理解为“现有运行时检查的直接替代”的建议。**
底层协议可以委托，强保护与验收前提仍不能靠 Skill 文本补齐。

## 2. 实验对象、授权与方法

### 2.1 固定工具与范围

| 工具 | 版本 | 使用方式 |
| --- | --- | --- |
| `@debugmcp/mcp-debugger` | 0.27.0 | 临时 stdio MCP；JavaScript adapter / js-debug；不启用 child 自动附加 |
| `@jaenster/node-debugger-mcp` | 0.3.2 | 临时 stdio MCP；JSON 输出；console-only 增量读取 |
| `chrome-devtools-mcp` | 1.15.0 | 连接案例既有 browserUrl；关闭 usage statistics、更新检查与 performance CrUX |
| 官方 MCP SDK | 1.32.2 | 由专用 Node MCP 的传递依赖解析得到；使用现成 Client / StdioClientTransport |
| 官方 Node CLI | 当前宿主既有入口 | 通过持久交互终端操作；未安装或升级 Node |

三个候选只安装在隔离临时目录，禁用 npm 生命周期脚本；没有修改生产 package / lockfile 或用户级 MCP 配置。
SDK 没有另行新增为项目依赖。没有自行实现 MCP、DAP、CDP 客户端或 expect 驱动。

### 2.2 被测应用

- [Vue + Vite 案例](../examples/vue-vite-app/README.md)，使用既有 `electron-vite dev --watch` 入口及动态调试端口，不另起裸 Electron / Node / Chrome。
- 独立临时 `APP_DATA_DIR`，没有真实用户 profile 或生产凭据。
- 三次隔离启动：正向联合回归；两个 MCP 的 PID-only 对照；js-debug MCP 的冷态 PID+port 接入。
- utility 为 `task-indexer`。源码只传 `--inspect-port`，进程本身不打开 Inspector；冷态实验前 discovery 实际返回连接拒绝。
- 不复用会调用旧工具的 `withSession` / 宿主场景准备包装，仅复用既有应用启动部分。

### 2.3 证据层级与局限

- MCP 通过官方 SDK 调用，初始化后读取发布包的实际工具 schema，再按结果身份定向调用。
- 记录 **75 次 MCP 工具调用**，不包含 initialize、listTools、roots 与官方 CLI 终端操作。这个数字是调用记录数，**不是 75 个用例通过**。
- 核对应用自己的 PID、窗口、utility 索引状态、真实页面、trusted 事件及独立数据文件；不把 attach / `success` 当业务通过。
- 当前真实 Agent 宿主没有直接注册这些 MCP。本轮是工具与 Electron 组合验证，不是 P3 的原生工具可见性或自主 Agent 行为验收。
- 调用记录数包含初始化试探、负向检查和一次测试端会话字段修正；它不是性能基准，也不用于将测试脚本错误归因于提供方。

## 3. 已通过的检查

以下分别有实际操作与结果；不由旧实现或模拟响应代替。

| 检查 | 结果与证据 |
| --- | --- |
| 官方 CLI 接 main | 显式连接 main endpoint；运行中读取实际 PID、Electron 窗口与 utility 列表 |
| 官方 CLI 暂停/恢复 | 求值中触发 `debugger`、读取 backtrace、`cont` 恢复；`.exit` 正常退出 |
| 官方 CLI 接 utility endpoint | 读取不同于 main 的 PID，以及索引 size / generation；退出后应用仍运行 |
| js-debug MCP 接 main | `stopOnEntry:false` 返回 running；暂停后求值核对 PID / BrowserWindow，之后恢复 |
| js-debug MCP 接已有 utility | 独立 sessionId，两个会话不混用；编译后 JS 日志点 verified，真实添加后读到日志点与索引输出 |
| js-debug MCP 冷态 PID+port 接入 | 前置 discovery 连接拒绝；同一调用提供 PID、实际 port 后 running；暂停求值核对真实 utility PID 和初始索引，恢复后 detach |
| 专用 Node MCP 运行中求值 | 显式使用 main / utility 各自 `id`；以 JSON 字符串读取不同 PID、窗口数量、索引 size / generation，无需先暂停 |
| 专用 Node MCP 单流增量日志 | console cursor 基线后新增任务只读到新 generation；再读同一 cursor 返回空，不将旧索引日志当新证据 |
| renderer 快照与输入 | 在真实 Task Board 上以 uid 定向操作；中文任务添加到页面与独立 tasks.json |
| renderer / utility 联合回归 | 两轮添加使任务总数从 2 到 3 再到 4，utility size / generation 同步变化；搜索各自的唯一任务标题只显示对应任务 |
| 真实输入 | 仅在测试页面添加观察器；实际点击与输入事件的 isTrusted 为 true，未以 DOM `.click()` 代替 |
| 快捷键清空受控搜索 | 从有文本的搜索框发送 Control+A / Backspace；query 为空，实际恢复显示全部 4 条任务，输入为 trusted |
| renderer 截图 | 提供临时目录的 MCP roots 后落盘成功，并通过图像查看工具检查对应 Task Board 截图；未借此证明根因 |
| detach / 提供方退出 | 明确不终止目标；两种 Node MCP 退出后仍可通过 renderer 读业务状态，main / utility discovery 仍在线；Chrome MCP 退出后应用仍在线 |
| 错对象负向 | 不存在的 Node session 与 renderer page 被拒绝，没有默选另一个对象；专用 Node MCP 多会话省略 ID 被拒绝 |

## 4. 未通过或存在限制的检查

### 4.1 js-debug MCP 的运行中求值不满足当前等价替换

运行中调用 `evaluate_expression` 返回：

> Cannot evaluate: debugger not paused.

暂停后，同样的窗口/PID观察可以读取。这里限制的是 `@debugmcp/mcp-debugger@0.27.0` 的工具包装，**不是 js-debug 协议只能暂停求值**。

如果采纳这一入口，Skill 必须显式编排暂停→定位→恢复→重建证据基线→真实回归，不能默降为“暂停帧里得到期望值即通过”。
若产品要求频繁、无暂停的 main 状态观察，这个包装不是首选等价替代。

### 4.2 PID-only 与实际端口

| 路线 | 冷态实测 |
| --- | --- |
| 官方 `node inspect -p` | 激活了 utility Inspector，但尝试连接默认 9229，附着失败；之后通过实际 endpoint 连接成功 |
| js-debug MCP 只传 PID | 同样激活了 Inspector，但误查默认 9229；错误明确提示提供实际 inspect port |
| js-debug MCP 传 PID+port | 在另一份 Inspector 仍关闭的案例中一次成功，运行时 PID 核对正确 |
| 专用 Node MCP 传 PID | 明确返回 Windows 不支持 PID 接入；之后 discovery 仍连接拒绝，没有激活 |

因此 PID 是进程身份，不自动提供端口发现保证。
案例恰好已有选端口的前提；没有实际端口时不能猜，不能偷偷复制旧端口扫描或 locator 实现。
专用 Node MCP 需要已有 endpoint，或另一个被明确授权的激活步骤。

### 4.3 专用 Node MCP 的暂停可能延迟生效

对空闲 main 调用 `debug_pause` 返回 running；立刻读栈仍未暂停，continue 被拒绝。
随后发起只读 app:info 请求，并等待 pause，观察到 paused；恢复后 app:info 才完成。

这是“请求过暂停但尚未停下”的状态，不等于“没有任何影响”。Skill 必须处理后续暂停，不应看到 running 就直接宣称调试器不会影响业务操作。
本轮证明了该条件下的恢复流程，没有证明所有阻塞/异常路径。

### 4.4 求值结果与 renderer 清空

- 专用 Node MCP 的 `returnByValue:true` 对对象只返回 type / preview，未返回对象字段；JSON.stringify 的字符串 preview 可读。在本次 JSON 有限状态下可编排，但不是现有结构化结果的等价形状。
- Chrome `fill` 传空字符串返回成功；一次真实 Vue 搜索场景中，后续添加任务时查询值回到之前文本，列表仍被过滤。已读 Vue v-model / input 处理和 Chrome 的 Locator 委托路径，但未确认底层 Locator 的精确根因。
- 非空中文输入与搜索正常；从非空字段使用真实快捷键清空后正常。报告保留失败观测，不将它扩大为 Chrome 输入能力全部不可用。

## 5. 配置前提、跳过与未运行

### 5.1 因前提不足未完成的检查

- **TypeScript 原源码日志点**：案例开发输出没有对应 source map，原 TS 日志点 unbound。改用实际编译后 JS 后 verified 并命中；这不证明 TS source-map 能力通过，也不把缺少映射归因于调试器 bug。
- **初始截图文件输出**：测试端没有提供 MCP roots，工具正确拒绝临时目录写入；配置 SDK 的标准 roots 能力后成功。未扩大用户级权限；未来实际宿主是否提供需要的 roots 尚未验证。

### 5.2 本轮有意未运行

- 生产替换、打包迁移、全部现有回归，以及真实自主 Agent 的正向/伪证据负向场景。
- Linux / macOS、其他 Agent 宿主、其他 Electron 组合。
- preload 故障、IPC channel 错误、silent-send、返回值不符、损坏数据/窗口文件。
- 多窗口重名、DevTools 窗口、webview、HMR、主进程重启、窗口替换、renderer 崩溃与意外退出。
- 大日志流丢失/混流 cursor 复现、异步 Promise、执行超时取消、native 阻塞、硬禁用求值、远程 endpoint 拒绝等保护。
- 原生模块调试与源码/符号匹配。

以上不是 passed。混流 cursor 与目标执行超时风险仍沿用前轮源码判断，本轮 console-only 成功不能撤销它们。

## 6. 对重构选型的影响

| 产品侧优先级 | 更值得继续的路线 | 仍需承认的代价 |
| --- | --- | --- |
| 当前宿主持久终端、官方优先、尽量不加 Node MCP | 官方 Node CLI + Chrome DevTools MCP | 文本交互、显式会话与端口；当前宿主之外需验收 |
| 必须用 MCP，重视 main / utility 接管与源码定位 | 现成 js-debug MCP + Chrome DevTools MCP | routine evaluate 要暂停；必须恢复再回归；硬保护未等价证明 |
| 已有 Inspector endpoint，重视运行中同步取证 | 专用 Node MCP + Chrome DevTools MCP | Windows PID 不支持；结果形状与暂停时序；console-only，超时风险未解决 |

现在有依据说“可以委托已验证的底层能力”，**仍没有依据说“现有全部能力与保护可直接删除”**。

进入 P2 前需明确：

1. 第一版是否限定已实测的持久终端宿主，还是坚持通用 MCP 接入。
2. 接管默认未开调试口的 utility 是否为硬目标，实际 port 由谁提供。
3. 是否允许诊断中暂停；无扰动检查是否必须。
4. 哪些代码级保护必须保留，哪些可以经决策改为宿主前提。

P3 / P4 仍按规划中的验收门进行，本报告不授权正式兼容性承诺变更或删除旧实现。

## 7. 证据与清理

本轮读取：

- 项目两侧源码：main / indexer、preload、TaskBoard / tasks store，既有启动与场景包装。
- 三个固定版本的 npm 元数据、安装后的实际 CLI / MCP schema。
- 发布包中的专用 Node MCP PID 分支、Chrome input 的 Locator 委托路径。
- 当前 Node 自带 `internal/debugger/inspect` 源码，核对 PID 入口的默认端口行为。
- 应用输出、运行时身份、75 次 MCP 调用记录、独立任务文件、trusted 事件与截图。

测试 SDK 的沙箱加载限制和一次结果字段修正属于测试端问题，没有计为提供方缺陷。
服务通过现成 SDK 关闭，案例仅按本次 runner/子进程身份清理。既有 14 个未提交修改保留。
**清理状态：Blocked（部分已完成）**。测试服务已关闭，三份案例数据已清理；隔离安装目录与会话日志的递归清理命令被执行策略拦截，未执行。后续只读检查确认隔离目录与 6 个本次会话日志目录仍存在，不能宣称已全部清理。

隔离目录中的 `cleanup-targets.json` 已记录精确目标，供用户手动处理；不生成或执行绕过策略的删除方案。只清理这些本次创建的目标，不删除可能共享的上游缓存、其他会话或既有案例构建目录。

本报告保留必要结果；原始临时记录不作为随包运行组件，也不变成新的生产适配层。
