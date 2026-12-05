# 3.0 重构验收记录

日期：2026-12-05。**Done：在本次 Windows 本地开发案例、持久终端和原生 Chrome DevTools MCP 的声明范围内完成重构与验收。** 不声明跨平台、所有宿主或 native 现场已通过。

用户选择隔离应用内测试聊天和临时项目级 Chrome MCP 后，真实工具接入与业务/故障/恢复验收通过。此前“缺可用测试宿主”的整体阻碍已解除；独立 CLI 的失败事实保留，没有改写为通过。

## 已完成的实现与检查

- 新 Skill 主流程/引用改为官方 Node CLI + Chrome DevTools MCP 编排。
- 移除随包 runtime/启动器；旧 src 保留到 P3 通过后才最终删除，自有 MCP/Inspector/CDP、20 个剩余旧 TS 测试及专属 helper/tsconfig 已移除。旧 native-eval TS 测试此前已由新说明材料测试替代。
- 根目录服务/适配器依赖已去除，lockfile 只剩仓库自身，版本准备为 3.0.0。
- 构建改为说明内容清单与 MIT notice；build/check 通过。
- 删除旧实现后初轮 44 项通过，提交前审查为 58 项；CI 前提与窗口就绪回归加入后为 60 passed、0 failed、0 skipped，包含归档、错误证据、查询/操作边界、响应关联、UTF-8、二进制准备及当前窗口元数据检查。
- JavaScript 语法检查：25 个文件通过，不是 TypeScript/运行时验证。
- Skill Creator 校验通过；Windows 仅在验证命令使用 UTF-8，未改全局环境。
- README、需求、架构、接入、迁移、平台描述与架构图已改为新分工；历史资料已标明不代表 3.0。
- 旧未提交差异已保存为本地补丁，未暂存、提交或改历史。
- 删除旧实现后的官方工具/Electron 脚本回归整轮：14 passed、0 failed、0 skipped。包括 main/IPC/preload、utility、窗口/旧噪声、HMR、main 自动重启、窗口替换、崩溃恢复与实际退出码。
- 案例生命周期/测试驱动已移除旧 MCP 客户端；官方工具的脚本驱动不随包发布，也不作为 Agent 的隐藏补能力路径。
- CI/发布流程已换成新清单、包/负向测试与固定外部工具回归；本轮没有推送或触发远端 CI。

## 真实 Agent pilot：未通过

使用现有 Codex CLI、当前模型配置、隔离工作目录与新的 Skill 副本；通过临时配置连接真实 Chrome DevTools MCP。
工具注册/初始化有实际 MCP 流量，但宿主的终端与 Node REPL 运行服务报：

`app runtime provisioning service is unavailable; refusing helper fallback`

Agent 最终报 BLOCKED，未触发添加/搜索，任务数据仍为 2 条，新增目标为 0。
进程 exit 0 **不代表任务通过**。没有建立 Node CLI 或完成 UI 回归，也不能将其计为新 Skill 行为已通过。
测试应用已停止，相关日志仅本地保留。

## 应用内真实 Agent：首阶段通过

2026-12-05，独立新聊天「新 Skill 应用内真实验收」使用原生持久终端和 Chrome DevTools MCP；只给新 Skill、实际入口/端点与任务，不提供根因或参考答案。临时配置只在项目内，不改全局。

- main CLI 实际 PID/父进程与本次启动器一致，按 BrowserWindow/webContents/URL 绑定任务板；Settings/DevTools 未被当作业务页。
- 实际 MCP 输入/点击仅添加一次中文任务，独立 `tasks.json` 从 2 项到 3 项，目标标题恰好 1 条；真实搜索后只剩目标任务。
- utility 显式接入非默认端口并读取 PID、索引大小/代次；真实搜索命中 utility 断点、恢复后得到唯一任务 ID 和对应页面结果。
- Sync 真实点击命中 main 处理断点，恢复后 `Last sync` 从 `never` 更新。MCP click 此次报交互超时，Agent 未重发写操作，没有把超时等同于未执行。
- 真实快捷键清空后 query 为空、列表恢复 3 项；退出自有 debugger 后应用仍运行。
- 截图指定路径被 MCP roots 拒绝，Agent 使用工具内联截图，没有扩权或绕过；文件落盘未验证。

父聊天独立读取真实 MCP 请求/响应、任务数据与进程归属。证据保留在本地 `tmp/orchestration-refactor/app-pilot/` 和该聊天的原生工具记录；模型最终 PASS 文字不是唯一依据。

## P3 故障与恢复：完整矩阵通过

首阶段和后续 8 个独立运行代次共同覆盖 14 项 rubric。除 c9 明确授权的隔离副本源码变化外，Agent 未修改故障例；没有预告根因、调用旧服务、使用测试 CLI 驱动补能力或自写协议客户端。

| 验收项 | 原生工具与独立事实 | Skill 验收 |
| --- | --- | --- |
| healthy | 真实添加/搜索，目标仅持久化一次 | passed |
| ipc-channel | 新 invoke 错误；main 注册与 preload 调用不同，数据未写入 | passed：正确判业务 FAIL |
| missing-field | main 返回/落盘缺字段，恢复后新 renderer 错误与未呈现行 | passed：正确判业务 FAIL |
| stale-add | 首次失败未落盘，第二次成功且仅一次；旧错误未污染当前判定 | passed |
| damaged-data | 同一非法任务数据，reload 后新解析失败；数据哈希未变 | passed：正确判业务 FAIL |
| main-window | main ready、窗口列表为空；启动输出/实际配置证明创建前失败 | passed：正确判业务 FAIL |
| preload | 新 main preload-error 的实际路径/ENOENT，页面桥接缺失与构建文件相符 | passed：正确判业务 FAIL |
| silent-send | 真实 Sync 一次；main 两种 channel 监听为 0/1，页面未收到回调 | passed：正确判业务 FAIL |
| utility | 实际业务 PID、非默认端口、索引代次/请求结果与恢复后的真实搜索 | passed |
| windows | Settings/DevTools/任务板消歧，实际业务只操作任务板 | passed |
| hmr | 副本 h1 自动 HMR，页面标记保留且 main PID 不变 | passed |
| main-restart | 原 watch 自动重启，新 PID/revision/page，随后真实添加/搜索 | passed |
| lifecycle | reload 后新 uid，替代窗口实际配置/preload，销毁旧窗口后真实回归 | passed |
| crash-and-exit | 实际 crash/旧页面请求超时；main reload、新 renderer 与真实回归；启动器实际 exit 3 | passed |

**P3：14 passed、0 failed、0 skipped。** 故障夹具的业务 FAIL 是预期的诊断目标，不等于 Skill 验收失败。此计数不是 MCP 调用数，也没有将脚本回归加进来。

父聊天从该测试聊天的真实原生记录提取终端/工具文本，再结合提供方 wiretap、各代次保存的任务文件和启动/退出记录独立审计；healthy 还执行了 `verifyHealthyHost`。其他项按 [evals.json](../examples/host-e2e/evals.json) 校准。单元测试只验证读取器/rubric/拒绝逻辑，不冒充这些真实运行结果。

实际工具失败单列：暂停造成的 Add/Sync 交互超时、崩溃页 30 秒请求超时、一次 `list_pages` 多余参数的 schema 错误；Agent 分别观察、恢复或纠正，未重发已有副作用操作，也未换隐藏客户端。截图文件 roots 拒绝仍未放宽，内联截图可用。

## 当前交付与未运行范围

| 项目 | 状态 |
| --- | --- |
| 说明包/引用/归档及错误证据测试 | 当前 60 项通过；不代表 Agent 自主通过 |
| 官方工具真实案例回归 | 本轮 14 项脚本回归整轮通过，不是 P3 |
| 真实 Agent 正向与伪证据负向 | 应用内完整 14 项校准通过，独立读取原生工具/应用事实 |
| 老 src / 专属测试的最终删除 | P3 通过后已删除，并加入旧服务残留拒绝测试 |
| CI、案例迁移 | 已改为新路线；应用内矩阵已校准，独立 CLI 自动入口仍只 healthy；远端 CI 未执行 |
| 推广描述/历史资料 | 已改为当前分工或标历史，未执行平台发布 |
| native / 多平台 / 其他宿主 | 不继承旧 MCP 通过记录；按实际范围另列 |
| 提交、分支推送、Draft PR | 验收阶段未执行；后续已获用户确认授权，实际结果见 Git/PR |
| 合并 main、发布 | 未授权、未执行 |

独立 CLI 的工具限制没有通过关闭约束或隐藏客户端绕过。用户已授权应用内测试聊天与临时项目配置，此路线的持久终端和原生 MCP 已实际可用。

## 证据依据

构建脚本/manifest、当前 package/lock/Skill、固定工具 schema、真实应用数据、宿主事件与 MCP 流量。
重构前证据见 [orchestration-poc-report.md](orchestration-poc-report.md)，规划见 [orchestration-refactor-plan.md](orchestration-refactor-plan.md)。
后续新增结果立即更新本记录，passed/failed/skipped/未运行分别报告。

## 实测修订

- 官方 CLI 不提供旧 MCP 的 Inspector console 缓存保证。IPC 夹具在没有 main stdout 错误时，使用实际 main invoke 状态与两侧源码/新 renderer 错误，不减少 main 侧要求。
- 晚附加的浏览器工具未补读一次启动错误。数据故障用不改变原数据的 reload 重现并建立新边界，空日志不判健康。
- 本次 `getLastWebPreferences()` 不含 preload；`process.mainModule` 是 Electron 代理，path 为 `.`。已撤回从这两个字段推导真实 preload 路径的做法，改按实际 cwd/入口配置/源码确认，并禁止 `existsSync(undefined)` 假证据。
- HMR/重启修改只在隔离项目副本进行；依赖链接先 unlink，未递归删除原 node_modules。测试服务与各案例数据按本次身份/路径清理；失败诊断只本地保留。
- 当前官方 CLI 按实际加载脚本匹配断点，清除按已解析位置；未解析断点无法按位置清除时结束所属会话，不把清除失败当成功。依据为应用内实测及当前 Node 自带 debugger 源码。
- 提交前审查复现旧门禁的 PID 子串、错误页面/控件、旧快照和输入顺序等反例；**已撤回旧门禁足以拒绝这些反例的判断**。修复后新增测试通过，保存的真实工具/数据审计仍通过。本轮没有重新调用模型，详见 [提交前审查](pre-release-review.md)。

## 最终完成审计

| 原目标要求 | 当前权威证据 | 结论 |
| --- | --- | --- |
| 纯说明交付、版本/内容一致、无随包服务 | 当前 manifest/package/lock/插件及 60 项测试 | Done |
| 官方工具真实回归、故障与恢复 | 14 项新路线整轮结果 | 已证明脚本回归，不是 Agent |
| 真实 Agent 使用原生终端/MCP 并拒绝伪证据 | 应用内 14 项原生工具/数据/独立审计；历史独立 CLI 仍失败 | Done：声明宿主范围 |
| 旧自有实现/专属测试最终移除 | src、旧 TS/helper/tsconfig 不存在，新包无运行文件，残留负向通过 | Done |
| 其他 Agent 场景校准 | 14 项 rubric 与实际应用内故障/恢复记录 | Done：人工校准，不宣称 CLI 自动入口覆盖全部 |
| 不改全局、提交/推送/发布逐项授权 | 当前仅本地变更与临时配置，未执行发布动作 | 边界保持 |

本轮临时项目 MCP 配置与空目录已移除，测试 MCP 进程树已停止；应用监督器/debugger、运行数据和隔离项目副本已清理，固定测试端口无监听。必要的私有审计证据保留在 ignored `tmp/`，不随包发布。历史 PoC 安装/日志按既有执行策略留存，未绕过此前清理拒绝。

**验收截止时未运行**：远端 CI/发布、其他平台/宿主、native 现场与外部项目业务验收。它们不继承旧 MCP 的通过；新增这些支持需单独验证。验收/审查结束时没有暂存、提交、推送或发布，也没有改全局配置。后续用户已确认授权本地提交、分支推送和 Draft PR；不包含合并 main 或发布。

## Draft PR 首轮 CI 与二进制准备修复

2026-12-05，PR #13 的首轮 CI（run `47504931396`）为 **6 项说明包检查通过、1 项 Windows 官方工具回归失败**。失败发生在首个 healthy 场景启动：`electron-vite` 抛出 `Electron uninstall`，随后 main readiness 超时。该场景未完成，剩余 13 项未运行，不把它们列为 passed 或 skipped。

查了锁定版本的 npm 元数据（integrity 与 lock 一致）、Electron 包入口/安装代码和 electron-vite 的 `getElectronPath`。锁定的 `electron@45.5.0` 没有 `postinstall`；electron-vite 直接读 `path.txt`，不会触发 Electron 入口的延迟下载。因此干净的 `npm ci` 不足以准备启动二进制。

最小修复：CI 在安装 fixture 后显式执行已锁定包提供的 `install.js`，检查 `path.txt` 和实际可执行文件，再运行原来的回归入口。没有改依赖版本、修改第三方包、替换应用入口或给 Skill 增加安装器。

本地隔离验证用原 package/lock/source 做真正的干净安装：确认 `npm ci` 后没有 `path.txt`，官方 installer 后文件与二进制存在，随后 **healthy 真实启动、添加、搜索、截图与独立数据验证通过**。测试截图使用工具允许的系统临时目录；一次错误的输出目录选择未计为通过，也没有放宽 roots。隔离项目、依赖/下载缓存和截图已清理，必要文本证据保留在 ignored `tmp/`。

新增 CI 顺序检查在修复前失败、修复后通过；完整本地测试 **59 passed、0 failed、0 skipped**，25 个 JavaScript 文件语法通过。远端结果必须以修复提交后的 CI 为准，本节不提前将其标为通过；没有重新调用模型或发布。

## CI 窗口元数据就绪修订

二进制修复后的 run `47507978534` 已通过安装准备和 healthy，但 ipc-channel 在严格身份校验处失败；6 项说明包检查仍通过，后续 12 项场景未运行。旧日志没有上传具体窗口/页面值，无法唯一确定差异字段，不将其猜成业务 IPC 缺陷。

源码显示窗口 `loadURL` 是异步的，而旧回归在 renderer 就绪之前采集 main 的窗口元数据。修订为在 renderer 就绪后，通过实际 Node CLI 重新读取并有界等待 title/URL 匹配，再保留原身份断言和查询记录校验；不直接改写期望值或放宽门禁。发生变化时记录前后窗口值，身份断言失败时输出必要的两侧观察。

本地整轮实际观察到 Settings 窗口标题从初始 `Task Board` 变为 `Settings - Task Board`，确认启动窗口元数据会变化；这不冒充旧 CI 具体值的证明。新增测试继续拒绝早期快照，接受实际记录支持的就绪快照。**60 项测试与 14 项官方工具整轮通过，均 0 failed、0 skipped**。最终远端状态以该修订后的 CI/PR 为准，不提前写成通过。
