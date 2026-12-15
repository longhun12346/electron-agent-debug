# 3.0 重构验收记录

日期：2026-12-05。**核心重构、原 14 项及新增 6 项 Windows 应用内验收已通过；合并、发布和平台终态按闭环清单独立核对。** 不声明跨平台、所有宿主或 native 现场已通过。后续闭环清单见 [refactor-closure.md](refactor-closure.md)；下文保留各阶段实际结果，不将当时（2026-12-05）状态当成当前终态。

> 本记录中的检查计数与“最终/当前”表述均为当时（2026-12-05）快照。2026-12-15 本地修复批次修改了 e2e 脚本断言，20 项脚本 e2e 尚未在新工作树上重新运行；未运行范围见 [refactor-closure.md](refactor-closure.md) 的“2026-12-15 本地修复批次”。

用户选择隔离应用内测试聊天和临时项目级 Chrome MCP 后，真实工具接入与业务/故障/恢复验收通过。此前“缺可用测试宿主”的整体阻碍已解除；独立 CLI 的失败事实保留，没有改写为通过。

## 已完成的实现与检查

- 新 Skill 主流程/引用改为官方 Node CLI + Chrome DevTools MCP 编排。
- 移除随包 runtime/启动器；旧 src 保留到 P3 通过后才最终删除，自有 MCP/Inspector/CDP、20 个剩余旧 TS 测试及专属 helper/tsconfig 已移除。旧 native-eval TS 测试此前已由新说明材料测试替代。
- 根目录服务/适配器依赖已去除，lockfile 只剩仓库自身，版本准备为 3.0.0。
- 构建改为说明内容清单与 MIT notice；build/check 通过。
- 删除旧实现后初轮 44 项通过，提交前审查为 58 项；CI 前提与窗口就绪回归加入后为 60 项。闭环补充及生命周期检查后当时为 **69 passed、0 failed、0 skipped**，包含归档、错误证据、查询/操作边界、响应关联/来源隔离、UTF-8、二进制准备、窗口就绪及原生 stdin 读取检查。
- JavaScript 语法检查：当时 **27 个文件通过**，不是 TypeScript/运行时验证。
- Skill Creator 校验通过；Windows 仅在验证命令使用 UTF-8，未改全局环境。
- README、需求、架构、接入、迁移、平台描述与架构图已改为新分工；历史资料已标明不代表 3.0。
- 旧未提交差异已保存为本地补丁，未暂存、提交或改历史。
- 删除旧实现后原官方工具/Electron 回归为 14 项；闭环补充后的当时（2026-12-05）整轮为 **20 passed、0 failed、0 skipped、未运行 0**。包含原 main/IPC/preload、utility、窗口/旧噪声、HMR、重启/崩溃恢复与六项补充专项。
- 案例生命周期/测试驱动已移除旧 MCP 客户端；官方工具的脚本驱动不随包发布，也不作为 Agent 的隐藏补能力路径。
- CI/发布流程已换成新清单、包/负向测试与固定外部工具回归。验收阶段未推送；随后 Draft PR 的 CI 当时（2026-12-05）已通过，见末尾远端结果。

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

## P3 故障与恢复：原 14 项矩阵通过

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

## 当时交付与未运行范围（2026-12-05 快照；后续状态见闭环清单）

| 项目 | 状态 |
| --- | --- |
| 说明包/引用/归档及错误证据测试 | 当时 69 项通过；不代表 Agent 自主通过 |
| 官方工具真实案例回归 | 当时 20 项脚本回归整轮通过，不是新增 Agent 校准 |
| 真实 Agent 正向与伪证据负向 | 原 14 项及补充 6 项校准通过，独立读取原生工具/应用事实；不计失败的 guest fill 路线 |
| 老 src / 专属测试的最终删除 | P3 通过后已删除，并加入旧服务残留拒绝测试 |
| CI、案例迁移 | 已改为新路线；应用内矩阵已校准，独立 CLI 自动入口仍只 healthy；HEAD `8a65fb3` 的远端 CI 7/7 成功 |
| 推广描述/历史资料 | 已改为当时分工或标历史，未执行平台发布 |
| native / 多平台 / 其他宿主 | 不继承旧 MCP 通过记录；按实际范围另列 |
| 提交、分支推送、Draft PR | 当时状态：原重构已提交并推送至 `codex/orchestration-refactor-plan`；PR #13 Open / Draft，未合并。后续已合并并发布 3.0.x，见闭环清单 |
| 合并 main、发布 | 当时未授权、未执行；后续状态见 [refactor-closure.md](refactor-closure.md) |

独立 CLI 的工具限制没有通过关闭约束或隐藏客户端绕过。用户已授权应用内测试聊天与临时项目配置，此路线的持久终端和原生 MCP 已实际可用。

## 证据依据

构建脚本/manifest、当时（2026-12-05）的 package/lock/Skill、固定工具 schema、真实应用数据、宿主事件与 MCP 流量。
重构前证据见 [orchestration-poc-report.md](orchestration-poc-report.md)，规划见 [orchestration-refactor-plan.md](orchestration-refactor-plan.md)。
后续新增结果立即更新本记录，passed/failed/skipped/未运行分别报告。

## 实测修订

- 官方 CLI 不提供旧 MCP 的 Inspector console 缓存保证。IPC 夹具在没有 main stdout 错误时，使用实际 main invoke 状态与两侧源码/新 renderer 错误，不减少 main 侧要求。
- 晚附加的浏览器工具未补读一次启动错误。数据故障用不改变原数据的 reload 重现并建立新边界，空日志不判健康。
- 本次 `getLastWebPreferences()` 不含 preload；`process.mainModule` 是 Electron 代理，path 为 `.`。已撤回从这两个字段推导真实 preload 路径的做法，改按实际 cwd/入口配置/源码确认，并禁止 `existsSync(undefined)` 假证据。
- HMR/重启修改只在隔离项目副本进行；依赖链接先 unlink，未递归删除原 node_modules。测试服务与各案例数据按本次身份/路径清理；失败诊断只本地保留。
- 当时（2026-12-05）核对的官方 CLI 按实际加载脚本匹配断点，清除按已解析位置；未解析断点无法按位置清除时结束所属会话，不把清除失败当成功。依据为应用内实测及所核对 Node 自带的 debugger 源码。
- 提交前审查复现旧门禁的 PID 子串、错误页面/控件、旧快照和输入顺序等反例；**已撤回旧门禁足以拒绝这些反例的判断**。修复后新增测试通过，保存的真实工具/数据审计仍通过。本轮没有重新调用模型，详见 [提交前审查](pre-release-review.md)。

## 当时（2026-12-05）完成审计

| 原目标要求 | 当时（2026-12-05）权威证据 | 结论 |
| --- | --- | --- |
| 纯说明交付、版本/内容一致、无随包服务 | 当时 manifest/package/lock/插件及 67 项测试 | Done |
| 官方工具真实回归、故障与恢复 | 当时 20 项新路线整轮结果 | 已证明脚本回归，不是新增 Agent |
| 真实 Agent 使用原生终端/MCP 并拒绝伪证据 | 应用内 14 项原生工具/数据/独立审计；历史独立 CLI 仍失败 | Done：声明宿主范围 |
| 旧自有实现/专属测试最终移除 | src、旧 TS/helper/tsconfig 不存在，新包无运行文件，残留负向通过 | Done |
| 其他 Agent 场景校准 | 原 14 项和补充 6 项实际应用内记录 | Done：人工校准，不宣称 CLI 自动入口覆盖全部 |
| 不改全局、提交/推送/发布逐项授权 | 原重构后续已按授权提交、分支推送并创建 Draft PR；未合并或发布 | 边界保持 |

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

本地整轮实际观察到 Settings 窗口标题从初始 `Task Board` 变为 `Settings - Task Board`，确认启动窗口元数据会变化；这不冒充旧 CI 具体值的证明。新增测试继续拒绝早期快照，接受实际记录支持的就绪快照。**60 项测试与 14 项官方工具整轮通过，均 0 failed、0 skipped**。后续远端状态以该修订后的 CI/PR 为准，不提前写成通过。

## 已核验的远端终态与剩余闭环

2026-12-05，通过 `gh pr view 13` 与 `gh run view 47509067341` 核对：

- PR #13 的 HEAD 为 `8a65fb3d9d4d1e840cdf90dbc04bffa8a9449e48`，与该 CI run 的 head SHA 一致。
- run `47509067341`：**7/7 jobs 成功**。Ubuntu、Windows、macOS × Node 22/24 的六项说明包检查，加 Windows 官方工具真实回归。
- Windows 回归日志：**14 passed、0 failed、0 skipped**。这是脚本化官方工具回归，不是新增真实 Agent 测试。
- PR 仍为 Open / Draft，`main` 未合入本次重构；最新 release 仍为 `skill-v1.9.0`，没有 3.0 发布。

这撤回了将“远端 CI 未执行”作为当时（2026-12-05）状态的表述；前两轮失败与当时的未运行项仍保留为历史事实。上述 CI 只覆盖对应 HEAD，不证明后续未提交补丁已经通过远端 CI。

原规划 §6.1 的 utility 失败/退出/重启与 webview 等专项没有由原 14 项完整证明；文档迁移、普通 utility 搜索和窗口消歧不能代替这些实测。完整闭环须逐项保留证据，并按授权完成后续提交、CI、合并、发布及安装/平台检查。

## 本次闭环补充：本地真实组合通过，原生宿主校准待授权

2026-12-05，按原规划差集新增六项官方工具专项。当时（2026-12-05）代码使用项目原 `electron-vite dev --watch` 入口、官方 Node CLI 和 Chrome DevTools MCP 1.15.0 的公开 CLI；只在必要的隔离项目副本里启用 webview 或项目 utility 恢复策略，不改原案例业务源码、不安装新依赖、不实现协议或输入客户端。

| 专项 | 实际结果与范围 |
| --- | --- |
| utility-restart | 所属 utility 实际 exit 23；项目策略恢复，新 PID/显式激活接入；重新建索引及真实添加/搜索通过，main PID 不变 |
| same-title-windows | 两个同名同 URL 窗口先拒绝歧义，再按所属实例标记绑定；正确页面真实添加/搜索，另一个窗口未收到输入 |
| frames | 同源 iframe 的父 pageId/当前 uid；真实输入/点击与子 frame 结果通过，不继承跨源 frame 支持 |
| webview | main 实际 guest type/URL，默认不列 guest；实验选项后重新发现。fill 成功但 guest 仍空，聚焦未解决；真实 click + type_text 后中文值/按钮结果和宿主业务回归通过 |
| window-visibility | main 实际隐藏/最小化；两次截图有界超时，恢复所属 BrowserWindow 后有效 PNG、真实 UI/文件回归通过，未放宽 roots |
| js-dialog | 真实点击打开 alert；console.clear/旧输出裁剪后仍有当前 dialog；小范围 console 观察、显式 handle_dialog、新快照和真实回归通过 |

**当时（2026-12-05）本地验证**：

- 默认官方工具回归入口的完整 20 项：**20 passed、0 failed、0 skipped、未运行 0**。不是把多轮数量相加。
- 说明包/文档/负向/驱动记录测试：**64 passed、0 failed、0 skipped**。
- **27 个 JavaScript 文件语法通过**；不宣称额外 TypeScript 类型检查。
- build/check、Skill Creator 校验和 `git diff --check` 通过；清单仍为 11 个内容文件加 manifest，没有可执行服务。

必要私有证据在 ignored `tmp/orchestration-refactor/closure-check/`：`e2e-final.log`、`package-final.log` 与六项 `evidence.json`。新的恢复后业务回归复用现有 `verifyScenario("healthy")` 的身份/真实输入/暂停/独立文件门禁，不只信工具成功文本。

早期失败单列：frame 内联 handler 被案例 CSP 禁止，已改为正常事件监听而非关闭 CSP；截图曾选到非允许目录，改用 MCP 允许的系统临时目录；alert 打开时 `list_pages` 超时，改用已有当前页面的 console/dialog 观察；webview 的初始枚举/查询通过不能证明文本输入，**已撤回更广判断**，加强后实际键盘路线通过。它们不是被跳过的用例，也没有通过放宽断言制造通过。

**仍未通过 / 未执行**：新增 [六项原生宿主 Agent 校准](../examples/host-e2e/advanced-evals.json)、本轮新补丁的远端 CI、提交/推送、合并、3.0 发布及发布后的安装/平台同步。旧应用内 Agent 14 项仍单列，脚本 20 项不能替它们扩充计数。后续用户已明确确认本轮完整执行范围；实际结果如下，不把授权当成完成。

## 已授权的原生宿主补充校准：历史连接阻碍与恢复

用户明确授权复用既有验收聊天、必要临时项目级配置/模型调用，并在验收门通过后执行提交、推送、合并、3.0 发布和安装/平台刷新。创建了独立应用副本、数据与有上限的监督器，沿用原项目开发入口；未改原案例业务源码或全局配置。

- 前提检查：持久终端通过实际跨调用 stdin 探针；Chrome 工具定义仍暴露，不等于 transport 已连接。
- 第一阶段：官方 Node CLI 实际核对 main PID/启动器/cwd、两窗口及业务 utility；原生 `list_pages` 连续两次 `Transport closed` 后停止排查，自有 debugger 退出，数据仍为原 2 项。
- 按已授权范围准备新的仅项目级 MCP 配置：真实 Node 安装路径、固定已安装的 Chrome MCP、显式本次 browserUrl、原字节日志转发及官方配置监视，不安装依赖或放宽保护。
- 配置变更后的单次原生复验仍为 `Transport closed`；没有当前页面列表、快照、真实输入或业务结果。实际服务端口属于本次 main，不能据此把工具 transport 故障归因于应用无页面。

**补充 Agent：第一阶段三项 BLOCKED，尚未开始业务操作；第二阶段三项未运行。** 不是 6 项 failed/skipped，也不是脚本结果可代替的通过。需要宿主重载当前项目 MCP 连接，恢复后重新核对实际实例与页面；在此之前不执行后续提交、合并或发布。

### 宿主重启后的第一阶段

用户重启宿主并恢复目标后，原测试实例已停止，新实例沿用项目开发入口创建；所有旧 PID/page 失效。配置进程启动探针只证明程序可启动，没有发送 MCP 请求，不能算原生验收。随后原生 `list_pages` 实际返回新实例的两页，验收聊天独立完成：

- **同名窗口 passed**：按 main/preload/页面中的实例标记绑定 primary 与 secondary，窗口 ID 与 pageId 实际不同；仅 primary 真实添加/搜索，secondary 输入保持空、没有收到业务输入。
- **utility-restart passed**：旧 business PID 实际 exit 23，项目策略启动新 PID；显式核对真实端口并重新接入，索引从恢复后的 3 项更新为 4 项，真实搜索一致；退出旧 CLI 才放行退出的事实没有被当成错误的应用自动恢复。
- **frames passed**：父 page 的当前 uid 真实输入/点击；子 frame 实际值/输出正确，24 个 input 和 1 个 click 均 trusted，仅证明同源 about:srcdoc。

父聊天直接读取原生工具与 stdin 记录、实际任务文件（共 4 项、两个新增标题各一次）和 lifecycle 文件，未依赖模型最终 PASS。发现离线读取器漏识别 `Start-Process -FilePath (Get-Command node).Source` 的合法 CLI 启动方式：新增正向用例在修复前失败，修复后通过；旁边的非 Node 启动反例仍拒绝。只修正证据读取，不扩张提供方能力。

第二阶段三项继续校准；完整补充矩阵与发布闭环仍未宣告完成。

同时观察到父/验收聊天各自的 MCP 转发进程会写入同一诊断文件。旧记录没有来源标签，不能据此跨进程配对同号 response。当前校准改用验收聊天自身的原生记录和独立数据；新的转发记录加入独立 `traceSessionId`，读取器按来源及 request ID 配对。交错来源反例在修复前失败，修复后正确配对并拒绝其他来源的 response；UTF-8/原始转发字节测试仍通过。此标签只是验收日志来源，不是业务因果 ID，也不改变 MCP 原始消息。

### 输入隔离修订与完整补充矩阵

原生逐步定位发现 guest `fill` 返回成功却没有填入 guest，并把中文写到宿主新增框。只检查 guest 空值不足以判定无副作用；早期未连续采样的 frame 变化不能倒推具体步骤，已撤回该组合的完整通过判断。

修订为显式选取 guest、真实点击文本框、`type_text`、真实 Apply，再显式返回宿主/点击其输入框；前后检查 guest、宿主、frame、secondary 字段。新的 CLI 回归把宿主文本框预先聚焦：旧路线实际将完整标题写到宿主，隔离断言失败；新路线正确填入 guest、事件 trusted、宿主仍空并完成业务回归。未增加输入客户端、DOM 赋值或协议降级。

用户授权的新实例按更新后的 Skill 重做 guest 隔离，并完成 JS dialog。父聊天读取该聊天自身的原生记录，结合监督器保存的数据与生命周期文件独立审计：

| 补充项 | 当时（2026-12-05）证明 | 结论 |
| --- | --- | --- |
| same-title-windows | 两个同名同 URL 窗口按实例标记绑定；primary 真实写入一次，secondary 未收到输入 | passed |
| utility-restart | 实际非零退出、新 PID、明确端口重新接入、索引与真实搜索一致 | passed |
| frames | 同源 frame 真实输入/点击，实际值与 trusted 事件 | passed |
| webview | 实际 type/host/URL；更新后路线在新实例完成，旁侧字段和事件计数不变 | passed：不计失败的 fill |
| window-visibility | 隐藏截图超时、最小化截图成功；两种恢复后新证据及真实写入/搜索，保存的 final 数据确认恰好一次 | passed |
| js-dialog | 新 alert 与 console.clear 同时存在；显式放行、新快照、真实写入/搜索、独立文件恰好一次 | passed |

**补充原生宿主：6 passed、0 failed、0 skipped、未运行 0。** 与原 14 项合计为 20 个独立校准项目，不将 CLI 脚本或重复试探相加。失败的 guest fill、CLI 激活默认端口失败、截图超时和一个 debugger 自身 deadline 均保留为工具/路线事实，不隐藏为 skipped。

最小化控制共调用两次，其中第一次被插入的定位中断，没有截图；不伪称仅调用一次。旧实例达到原 45 分钟上限后清理，尚未运行的 dialog 在新实例重新绑定完成；没有延长旧实例，也没有从 deadline 后不可达归因于业务。一次声明的 5 分钟定位实际约 8 分钟，累计检查不足已记录，没有重写为按时完成。

必要私有审计在 ignored `tmp/orchestration-refactor/native-closure/audit.json` 及各实例原生文本/终端记录。读取器只保留截图文字/存在信息，不重新保存图片。当时（2026-12-05）本地完整包/文档/负向测试为 **67 passed、0 failed、0 skipped**，27 个 JS 文件语法、build/check、Skill Creator 校验通过。

测试应用、副本、数据与自有 debugger 已清理，本次三个调试端口无监听。宿主管理的 MCP 进程树终止命令被执行策略拒绝，未换壳绕过；仅撤回已核对的两个临时项目配置文件，不改全局或他人配置。宿主 MCP 生命周期回收不宣称已完成，后续单列。

## 补充提交后的 CI 与生命周期修订

提交 `cef9bf6` 的 run `47533819786`：六项说明包检查成功，Windows 官方工具回归 **19 passed / 1 failed / 0 skipped**。最后 `js-dialog` 失败于 CLI `start` 的外层 30 秒超时，尚未进入 dialog 业务操作；其他 19 项通过。没有合并或发布，也未把本地成功当远端成功。

读取固定提供方的启动/停止两侧源码：CLI 生命周期包含独立的 PID/ready 等待，以及可达 60 秒的非工具响应/停止阶段。包装器此前用统一 30 秒预算，且缺少启动前窗口状态记录。修订仅为 lifecycle 调用使用 90 秒有界预算，业务调用仍 30 秒；先等待项目自己生成的窗口可见、未最小化且已导航，再启动 renderer 工具，不强制创建或 show 一个替代窗口。失败时直接输出必要阶段、窗口、session 和应用尾部诊断，避免 CI 私有临时文件不可取得。

具体旧失败的唯一原因仍不能由缺失诊断确定，不将预算修订说成已证明的根因。新增 readiness/lifecycle 检查后本地 **69 项测试通过**，`window-visibility -> js-dialog` 相邻真实回归 **2 passed / 0 failed / 0 skipped**。后续远端结果必须以修订后的 HEAD/run 为准，旧失败保留。

修订提交 `18c782d` 的 run `47535826332` **7/7 jobs 成功**，六项说明包各 69 passed，Windows 官方工具 20 passed / 0 failed / 0 skipped。按授权将 PR #13 合并为 `35c98af`，本地 main 快进同步；没有改写历史。

合并后的 run `47536509379` 又在不同场景失败：六项说明包通过，Windows **11 passed / 1 failed / 0 skipped，后续 8 项未运行**；`main-restart` 在新 PID/revision 的等待处超时，旧页面仍可观察。PR 与 merge commit 的源码树完全一致，但不能用 PR 成功覆盖 main 的失败，3.0 尚未发布。

检查 harness 与 electron-vite 两侧：提供方 watch hook 杀旧进程后立即启动新进程；原测试则在等待中反复附加仍可能是旧的 Inspector。后续本地修订先观察 websocket endpoint 身份变化才附加，附加后仍核对实际新 PID/revision，30 秒门禁不放宽；失败诊断保留 watcher 输出和最后观察。当时（2026-12-05）**70 项本地测试及 main-restart 单项通过**，唯一旧根因仍未确定。该后续修复需要新的修复 PR 和新 main CI，不能直接推 main 或以本地通过发布。
