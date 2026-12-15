# 3.0 重构闭环清单

目标：完整完成本次重构闭环，而不是把已通过的子集改名为全部完成。更新日期：2026-12-06（原审查快照）；2026-12-15 补充最新核对，见下一节。

本文件的静态执行状态是**发布前审查快照**，用于说明提交时通过了哪些门禁；不是自动更新的远端仪表盘。后续 CI、PR 合并、Release 和目录刷新以对应远端记录及最终交付报告为准，不能把本快照中的“待执行”误读成永久现状。

## 2026-12-15 最新核对

以下为发布后的实际远端与本机状态；上文原审查快照保留为历史记录，不代表当前待办。

| 项 | 核对结果 |
| --- | --- |
| 仓库版本与 HEAD | `main` 为 `42e2f68`（2026-12-14，Skill 3.0.6），与 `origin/main` 同步；当时核对工作区干净。当前工作树含 3.0.7 及 2026-12-15 本地修复批次的未提交修改 |
| HEAD CI | run `49271790986`：7/7 jobs 成功（6 个说明包矩阵 + 1 个 Windows official-tools） |
| 本地包校验 | `check:skill` 通过（instruction-only，3.0.6，11 个打包文件）；120 passed / 0 failed / 0 skipped；32 个 JS 文件语法检查通过（仅语法，不是 TypeScript 运行时检查） |
| GitHub Release | `skill-v3.0.6` 于 2026-12-15 发布（Latest），tag 指向 `42e2f68`；release workflow run `49454885755` 成功；资产 `electron-runtime-debug.zip`（71434 B）、`.sigstore.json`、`SHA256SUMS` |
| 发布包校验 | ZIP SHA-256 `c13c49a606c5ce3c061244fbfd6681f26795adf9647bed6559e5cfabb4de0575` 与 `SHA256SUMS` 一致；`gh attestation verify` 退出码 0；解包 12 个文件与仓库逐一一致 |
| 3.0.2–3.0.5 | 没有单独的 tag/release；这些改动包含在 3.0.6 发布包中，不以历史版本单独发布 |
| OneTool（skillId 52060） | 平台 version `1.0.26` / versionId `120775`，`published_hub`，2026-12-10 17:09 发布；展示描述与 3.0.6 文档一致，标识仍为 `electron-debug`（展示名 Electron Runtime Debug） |
| OneTool 包内容 | 1.0.26 的 SKILL.md 对应 `2bb0b79`（name 适配为 `electron-debug`），未包含 `42e2f68` 的复验路由/描述更新与 Dependabot 配置移除；需要同步时另行执行平台更新 |
| 本机安装 | `~/.dsh/skills/electron-runtime-debug` 与 `~/.agents/skills/electron-runtime-debug` 均为 3.0.6，仅与 HEAD `42e2f68` 的 12 个文件 0 差异；旧 2.1.1 副本已替换。当前工作树已是 3.0.7 加本批未提交修改，尚未重新安装或核对已安装副本 |
| Dependabot | 仓库配置已在 `42e2f68` 移除；5 个旧 PR（#5/#7/#16/#17/#18）已关闭，无开放 PR |
| 未验证 | 本次发布未重跑端到端 Agent 行为验收；OneTool 包内容尚未同步到 `42e2f68`；人工审批机制与其它宿主/平台仍未验证 |

本地 OneTool 快照见 ignored 的 `tmp/onetool-52060-current.json`（仅本机，未纳入版本库）。

## 验收与发布门

| 门 | 必须证明的结果 | 当前证据 / 状态 |
| --- | --- | --- |
| P0–P2 | 官方 Node CLI + Chrome DevTools MCP、纯编排、明确安全/宿主边界 | 当前 requirements、Skill、manifest 与无根依赖：已通过 |
| P3 原矩阵 | 真实 Agent 完成诊断/恢复，并拒绝错对象、旧证据、伪点击与暂停替代回归 | 应用内 14 项人工校准：已通过；独立 CLI 仍因宿主服务不可用未通过 |
| P3 补充专项 | utility 非零退出/重启与新 PID 接入、同名窗口、frame/webview、可见性与 JS 对话框恢复 | 新增原生宿主 6 项及独立审计全部通过；失败的 guest fill 不计入通过，更新后隔离路线在新实例验证 |
| P4 | 删除旧生产实现、包自包含、无隐藏客户端、案例/CI 新路线 | 3.0.0 最终 main CI 7/7 成功：六项包各 70 passed，Windows 官方工具 20 passed；3.0.1 只修 native 指引与版本，必须通过自己的新 HEAD CI |
| P5 迁移 | 不兼容说明、安全承诺变化、外部工具准备、平台描述一致 | 3.0.0 实际发布、两种隔离安装和平台 12 文件字节比对已通过；3.0.1 增补返回前环境裁剪门禁，不宣称已完成 native 现场验收 |
| 新补丁提交与 CI | 明确提交/推送授权，精确暂存，通过新 HEAD 的 CI | 本轮已明确允许 3.0.1 提交、推送和 Draft PR；待新 CI，不用 3.0.0 成功替代 |
| PR 合并 | 明确授权，待新 PR CI 通过后合入 main，核对合并 SHA/CI | 原 #13/#14 已合并；已授权新补丁 CI 通过后合并，仍需核对新 main CI |
| 3.0 发布 | 明确授权；tag 与 manifest 版本一致、release workflow 成功、归档/校验和/证明一致 | `skill-v3.0.0` 已完成真实资产/证明核验；`skill-v3.0.1` 待新 CI 与发布工作流，不能覆盖旧 tag |
| 安装与发现 | 隔离安装实际新版本内容；核对新名平台快照，披露旧名和审计状态 | 已授权新发布后的安装/刷新检查；旧名下架和第三方审计结果按用户明确要求作为非阻塞跟踪项，不冒充主动删除或审计通过 |

## 证据分层

- 单元、文档、包与负向：只证明相应契约。
- 官方工具真实应用回归：证明选定工具组合和案例，不证明 Agent 自主流程。
- 原生宿主 Agent：审核实际终端/MCP记录与独立应用事实，不以模型最终 PASS 为准。
- 合并、发布、平台：分别查看实际远端状态，不以“准备好了”代替执行成功。

参考：[需求](requirements.md)、[原规划 §6.1](orchestration-refactor-plan.md#61-真实场景清单)、[历史及最新验收](refactor-validation.md)。

补充 Agent 校准清单见 [advanced-evals.json](../examples/host-e2e/advanced-evals.json)。用户在闭环方案后回复“可以”，已明确允许复用验收聊天、必要临时项目配置和模型调用，并在全部验收门通过后提交、推送、合并、发布及安装/平台检查。此处是当前授权的执行记录，不是文件自行授予权限，也不扩大到全局配置或降低保护。

此前原生 `list_pages` 返回 `Transport closed`，配置变更后的单次复验也失败，第一阶段未开始写操作；该历史失败不改写为通过。用户重启宿主、恢复目标并重建隔离实例后，原生 MCP 实际返回当前页面。

第一阶段同名窗口、utility 退出/重启、同源 frame 三项通过时，另外三项尚在校准，发布门没有提前放行。父聊天结合原生工具记录、任务文件和 utility 生命周期日志独立核对；读取器针对实际出现的内联 Node 路径解析补充正向/负向测试，未修改调试提供方或放宽 PID/真实输入要求。

补充六项现已全部通过。guest 输入发现旁侧副作用后没有以字段恢复冒充通过；更新后的真实选页/click/type_text 路线完成新实例输入隔离，旧实例 visibility 的保存数据补足独立文件核验，JS dialog 在新实例完成。当前阻碍不再是 P3；按条件授权继续提交、新 CI、合并与发布。

清理：实例、数据和 debugger 已结束，临时项目注册文件已移除，调试端口无监听。用户改为 on-request 并完成真实审批探针后，旧清理重新验证并获批准：两份安装副本、旧 PoC 和六个旧 debugger session 日志目录均已删除，后验确认 9 个目录不存在。原两闲 MCP 已退出，不需要终止任何进程；保留发布资产及最终 Agent 证据，不删除共享缓存或其他会话。

## 3.0.1 后续与外部跟踪项

已读取 mcp-windbg v1.7.0 的 schema、服务端输出选择及上游测试，确认默认初始环境裁剪，也确认显式全量读取和命令行不在保护范围。3.0.1 据此修正 native/native-startup 指引，移除未验证正则并要求实际版本/schema/返回前保护；8 项独立纯输出契约测试通过，不等于真实 MCP/native 附加验证。

用户本轮明确允许新补丁提交、推送、创建 Draft PR、CI 通过后合并与发布，并明确旧名下架及 Snyk 结果不作为本次闭环阻塞项。仍须披露旧条目、审计发现和未验证范围；外部审计 fail 不改写为 pass，Skill 的必要安全/身份/恢复/真实回归门禁不降低。此处记录授权，不自行授予后续其他操作权限。

## 不能静默扩大的边界

首支持范围仍为 Windows、本地开发 Electron、持久输入终端；其他平台/宿主不继承说明包 CI 的兼容性结论。原生现场要求是保留匹配源码/符号、授权附加与恢复后回归的升级路径，不要求本轮把所有 native 产品都验收。

Electron 原生系统对话框需要用户操作或经授权的外部工具；JS `handle_dialog` 不证明原生对话框支持。若具体专项需要缺失的权限/宿主能力，应保留 Blocked 及所需输入，不能删掉要求制造完成。


## 2026-12-15 本地修复批次（未提交、未发布）

本批按复核优先级完成本地代码、文档与 CI 配置修改；未执行 `git commit`/`push`/`tag`/`release`、OneTool 平台同步或真实 Agent 重验（这些需要另行明确授权与可用宿主）。

本地验证：

- `npm run check:skill`：instruction-only，3.0.7，11 个打包文件通过。
- `npm test`：本次修改前基线为 134 passed / 0 failed / 0 skipped，本批改动后集成复跑为 180 passed / 0 failed / 0 skipped（Node v24.21.0，Windows 本机；含版本中立指引、DSH 模板、DSH 宿主事件校验与通用 Node range 检查）。
- `npm run test:e2e`：20 passed / 0 failed / 0 skipped / notRun 0（本机已安装 official chrome-devtools-mcp CLI，1.15.0 与全局 1.16.0 均通过；脚本化官方工具回归，不是真实 Agent 自主验证）。
- `node examples/host-e2e/dsh-smoke.mjs --model-patch <local overlay>`：DSH headless 真实宿主自动入口 healthy 通过（临时项目 Skill 副本、隔离 Electron 夹具、持久终端 terminal_open/send/read 的官方 Node CLI、mcp__chrome-devtools__* 真实 UI 添加/搜索、独立 tasks.json；本地模型 overlay 未提交，Codex 自动入口仍未运行）。
- `npm run lint`：32 个 JS 文件语法通过（仅语法，不是运行时验证）。
- **未运行**：真实 Codex 宿主自动入口（已改为隔离 `CODEX_HOME` 并从 `rollout-*.jsonl` 还原会话边界；真实 Codex 是否写出该格式记录及隔离认证前提未验证，缺失时明确报缺少前提、不产生 PASS）、其余真实 Agent 校准场景与完整矩阵（本会话已执行 healthy 场景，见下）、CI/release/native-eval workflow、OneTool 平台同步。

本地改动摘要：

- **host 证据门禁**：PID 证据只接受宿主报告的运行中会话边界（`exec_command` + `write_stdin` 形成的 `nodeCliCalls`），拒绝纯文本/回显伪造 transcript；官方 CLI 识别改为结构化（首 token 为 node/node.exe 且首个非 flag 参数为 inspect，或结构化 Start-Process）；自写客户端/旧服务门禁加入脚本执行启发式并写明覆盖边界；host 自动入口改为消费隔离 `CODEX_HOME` 的 rollout 记录并补前提缺失 rubric。
- **脚本 e2e**：`paused` 改为真实 `main.paused`，healthy 场景验证通过后实际执行 pause/resume 并要求 paused 证据被拒绝；移除 `expected.mainPid` 自证比较，身份锚点改为 `parentPid === launchPid` 与 PID 查询记录一致；工具/应用/临时目录清理失败不再掩盖原错误；windows 场景 reload 后断言 console 噪声，核对 main 中 DevTools 已打开且默认 `list_pages` 精确列出 Settings 与 Task Board 两个业务页面（provider 1.15.0 默认不列出 devtools:// 目标）；夹具 stop 与端口冲突有界重试；pause/resume 失败附带输出尾部。
- **离线证据**：拒绝零证据的 PASS/FAIL；任一 `reportedOutcome` 为 `BLOCKED`/`SKIPPED`/`NOT_RUN` 或 `targets` 为空时须至少有一条非空 `limitations`；同一 operation 混用多个 `generation` 时，至少一条 `limitations` 须同时包含所有出现过的 generation 标识（仅通用说明不算）；脚本只检查结构与引用一致性，不判断 limitation 内容语义；Skill 参考与接入文档同步。
- **模板测试**：TOML 解析探测 `python3` → `python`（要求 3.11+），两者都不可用时明确失败而非静默 skip。
- **文档/版本/CI**：版本推进到 3.0.7；历史案例安装段与数字、安装命令测试去除非版本库 `TODO.md` 依赖、过期的“当前/未发布/11 个工具”表述修正；`build-skill` 与文档测试支持尖括号链接并给出非法百分号编码诊断；残留断言增加 `runtime/`、`dist/` 的 git 跟踪检查；文档一致性测试校验安装命令名与旧声明；native-eval 增加 `package-lock.json` 并改用 `npm ci`、固定 action SHA、补 permissions/timeout；CI/release 增加 setup-python（3.12，固定 SHA）；release 增加超时、`actions: read`、限定 push-to-main 的同提交 CI 成功门禁、attestation 有限重试与摘要不一致时拒绝覆盖。

### 本会话真实 Agent healthy 验证（2026-12-15，DeepSeek Harness）

由本聊天会话的 Agent 直接加载 `electron-runtime-debug` Skill，使用当前会话已加载的 `electron_debug_1`（Chrome DevTools MCP，`127.0.0.1:9222`）和持久终端里的官方 `node inspect`（`127.0.0.1:9229`），按项目原 `electron-vite dev --watch` 入口与隔离 `APP_DATA_DIR` 完成 healthy 正向验收，未使用 Codex 自动入口或脚本驱动：

- **身份**：`node inspect` 在持久终端返回 `exec('process.pid')` = `13532`，与 9222/9229 监听进程 PID 一致；同一会话查询 main 的 `BrowserWindow.getAllWindows()` 得到单个窗口 id=1、title=`Task Board`、url=`http://localhost:5173/#/`，与 MCP `list_pages` 的 pageId 1 一致。
- **真实输入与业务结果**：MCP `take_snapshot` 后 `fill` New task 为唯一标题 `agent-e2e-20261215-中文`、`click` Add，快照出现 `2 open of 3` 与新任务行；再 `fill` 搜索框后快照只显示该任务行。独立 `tasks.json` 共 3 条、唯一匹配该标题（done=false, assignee=Me）。
- **恢复与清理**：`.exit` 退出 Node CLI 后主进程 PID 仍存活、page 仍可发现；随后停止本次应用进程树并移除隔离数据目录。
- **范围**：这是真实 Agent 自主操作的单场景（healthy）正向观察，不是 `verifyHealthyHost` 自动证据比对或 wiretap 流量记录；其余 Agent 校准场景与完整矩阵未在本轮执行。


已知未完成/待后续授权：

- git commit/push、`skill-v3.0.7` tag、GitHub Release、OneTool（skillId 52060）平台内容同步、本机已安装 Skill 副本更新。
- 其余真实 Agent 校准场景与完整矩阵（本会话已完成 healthy 场景正向验证；其余场景需真实宿主与授权）。
- native-eval 新锁文件解析为 koffi 2.16.4 / electron 45.7.0（`package.json` 依赖范围未改）；未在 CI 实际运行。
- 20 项脚本 e2e 已在本机使用官方 chrome-devtools-mcp 1.15.0 CLI 完整复跑通过；本会话已完成真实 Agent healthy 场景；host 自动入口、其余 Agent 场景与 CI/release/native-eval 仍待真实宿主和远端验证。
