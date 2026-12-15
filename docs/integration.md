# 3.0 接入

## 1. 安装 Skill 与准备外部工具是两件事

Skill 源码位于 `skill/electron-runtime-debug/`，归档包含该目录的说明、引用、LICENSE 与 manifest。
它不附带可运行的 MCP；复制/安装 Skill 不会自动使 Chrome DevTools MCP 出现在当前宿主。

安装路径由宿主决定。覆盖已有 Skill、安装外部工具、注册 MCP、改变用户/项目配置前先取得同意。
Claude 插件通过仓库根的 `.claude-plugin/plugin.json` 声明 `./skill/`，只加载 Skill，不默认启动浏览器。

## 2. 分宿主接入，不自动注册

完整且自包含的 [接入模板与最小自检](../skill/electron-runtime-debug/references/mcp-setup.md) 放在安装 Skill 的 references 中：

- 先复用与当前实例匹配的已加载服务。全局 Skill 缺接入时优先用户级注册，项目级 Skill 或需要独立端点/权限时使用项目级；同机可以共用一个 MCP 包。
- Codex 用户级和项目级共用示例 17 项模板；Claude Code 用户级用宿主命令，项目级用 `.mcp.json`；DSH（DeepSeek Harness）在 profile 的 `cordis.patch.yml` 中用 `- insert:` 追加 MCP server 条目。修改宿主配置先取得对应授权，不覆盖其他服务或改审批策略。
- 稳定复用约定的回环端口，并行时一个服务一个端点。每次重新核对端点拥有者和页面，端点没变且服务可复用时不改配置、不重载。

Chrome DevTools MCP 不做固定版本基线。已有 MCP 经核对满足任务需要时优先复用，不因版本不同重装或降级。需要首次配置／安装、缺工具或用户要求更新时，先通过官方 npm 元数据查询当前稳定 `latest`（例如 `npm view chrome-devtools-mcp version` 或 `npm view chrome-devtools-mcp dist-tags.latest`），核对候选版本的 `package.json`（`engines.node`、`bin`）、`--help`、工具 schema 与安全能力，说明安装位置、版本和影响并获授权后安装该具体版本、记录实际安装版本；用户要求更新时再重新解析当前稳定版并按同样步骤核对。`latest` 只用于查询候选，不放进未经授权会自动更新的长期运行配置；`npx` 会执行且可能下载第三方代码，不作为无安装授权的接入步骤。Node 要求以所选版本自己的声明为准，不默认升级 Node。CI 锁定的 provider 版本仅是可复现的回归测试夹具，不是用户安装基线。

按所选安装版本的 `package.json` bin 映射确定 MCP entry，核对实际参数、工具 schema 及必要保护；不能直接照抄模板示例的白名单和开关，模板中的工具名与开关注明须以实际安装版本 `--help` 和 `tools/list` 为准，新版本新增工具按任务核对后再加入。替换绝对路径和实际 renderer 端口，再按宿主方式加载。静态文件存在、宿主初始化或工具列表可见，分别不等于已绑定正确实例、已取得权限或回归通过。

接入按“包已准备 → 配置已核对 → 当前聊天已加载 → 真实自检已完成”分阶段推进。启动前核对当前聊天工具是否足够，缺必要能力才经授权集中补齐，不在观察和交互任务之间反复切换。工具可用不等于本次业务动作已授权；指定工具链验收不能用其他截图工具替代后计为通过。

## 3. 可选只读接入检查

从本仓库运行 [check-access.mjs](../scripts/check-access.mjs)，占位符先替换：

```text
node scripts/check-access.mjs --project-root "<absolute-project-root>" --mcp-entry "<absolute-installed-chrome-devtools-mcp.js>" --main-url "http://127.0.0.1:<actual-main-port>" --browser-url "http://127.0.0.1:<actual-renderer-port>" --profile diagnostic
```

检查 MCP 版本元数据、bin 声明的 entry、目录和声明端点；拒绝 credentials、远端 host、带 query／fragment 的 endpoint 或 main/renderer 相同地址。这里只接受明确回环 IP，不解析 `localhost`。提供方版本本身不参与固定基线匹配，也不因版本不同使检查失败。

输出分开记录 `nodeRequirement.checkPerformed`／`matches` 和 `mcpEntryRole.checkPerformed`／`matches`，不再输出固定版本基线字段。`nodeRequirement` 对声明 `engines.node` 做通用 semver range 检查；范围缺失或不可解析时 `checkPerformed: false` 并给出警告，需按所选版本另核对，不猜兼容或不兼容。bin 缺失也不声称已确认 entry 角色。

配置预览不再依赖固定版本基线：静态检查通过、MCP entry 与声明的 bin 匹配且 Node 声明范围检查通过时输出 `rendererConfigPreview`；entry 角色未确认、检查失败或 Node 范围未检查时只给元数据和待核对提示，不把旧配置套到未知版本上。预览只含提供方启动参数，不生成白名单或激活能力。`--profile diagnostic` 允许求值，`--profile ui` 预览禁用开关。预览里的 `--workspace` 是项目目录示例，用户级复用不要照抄固定项目目录。白名单和审批设置以接入手册为准，不以整份报告覆盖宿主配置。

它不联网、不执行提供方、不扫描端口、不安装／启动应用、不写配置。只读取指定 entry 的祖先 package.json 元数据，不认证软件来源。`STATIC_CHECKS_PASS` 和退出码 0 **只表示已执行的静态输入检查通过，不证明 Node 要求均已检查、版本兼容或任何 live 能力**；同时读取未检查字段和 warnings，再做实际接入自检。

该脚本仅为仓库开发辅助工具，不随 Skill 安装成为运行依赖；没有脚本也可按 references 完成相同静态核对和真实自检。

## 4. 必须实际确认的能力

1. 沿项目自己的启动入口取得所有权和端点事实；静态检查不证明 main/renderer 端口角色正确。
2. 需要 main／utility 时，在同一持久终端用官方 Node CLI 获取实际进程证据。无持续 stdin 不能写交互代理补能力。utility 另按 serviceName/PID 定位，激活须授权，不能盲接默认 9229。
3. 需要 renderer 时，把服务端点及监听进程与本次实例对应，再用原生 MCP 选择正确页面，显式使用当前 pageId，交互使用新快照的 uid；多窗口先消歧，不能拿第一页或旧对象充数。仅截图且这些证据已确认目标时，不要求 Node Inspector。
4. 只在业务写入已授权时做最小真实回归，分别记录工具、运行身份、实际结果及未运行项。

纯视觉任务可按 [renderer 的展示 fixture 规则](../skill/electron-runtime-debug/references/renderer.md) 覆盖不自然出现的分支，必须记录实际 OS/展示分支、恢复结果及业务未运行项。视觉、交互、工具接入和环境收尾分开给结论；临时配置与开发实例是否保留按所有权和任务约定处理，不以局部清理受限推翻其他有效证据。

## 5. 权限能力与不能承诺的保护

| 可以配置的限制 | 不能替代的边界 |
| --- | --- |
| 提供方启动开关可禁用调用者 JS 求值入口，并关闭 DevTools UI 自动化（按实际安装版本 `--help` 核对） | 页面自身 JS、UI 触发逻辑和 Node CLI exec 不被一并禁用 |
| Codex MCP 工具白名单及审批；Claude Code、DSH 等宿主使用自身实际权限机制 | 不限制整个终端或所有绕行途径；不能假设不同宿主策略等价 |
| 提供方 filesystem roots／workspace | 已核对版本合并服务端与客户端 roots，并始终包含 OS temp（按实际安装版本核对）；不是“仅项目”，也不隔离整个进程 |
| 宿主工具等待期限、必要输出／截图预算 | 不保证目标执行终止或目标输出字节受到硬限制 |
| 接入前检查回环 endpoint 与实例身份 | 不成为持续强制的网络隔离；后续配置可变化 |

强求值限制、凭据隔离或整个进程的文件／网络隔离必须由有效宿主／OS 环境承担。模板不改变这个安全契约；缺少必要保护时只标受影响任务，不通过文字降低要求。

## 6. 统一证据与离线报告

先按安装 Skill 的 [操作记录模板](../skill/electron-runtime-debug/references/evidence.md) 写一份已脱敏 JSON。用现有业务 ID／唯一输入关联不同来源，不按时间接近制造因果。

仓库可选 [summarize-evidence.mjs](../scripts/summarize-evidence.mjs) 合并多个操作记录：

```text
node scripts/summarize-evidence.mjs operation-a.json operation-b.json
node scripts/summarize-evidence.mjs --format markdown operation-a.json operation-b.json
```

只读取明确传入的 JSON，不读取其中 `nativeRef` 指向的日志或调用工具。保留输入顺序、来源、运行代次与原始引用；拒绝重复 ID、错目标／代次、未解析关联、零证据的 PASS／FAIL、仅凭时间的因果声明，以及：任一 `reportedOutcome` 为 `BLOCKED`／`SKIPPED`／`NOT_RUN` 或 `targets` 为空却没有至少一条非空 `limitations` 说明缺少的信息；同一 operation 混用多个 `generation` 时，没有任何一条 `limitations` 同时包含该 operation 出现过的每一个 generation 标识（只写通用说明不算）。额外字段不复制到输出；必要 summary／标识仍需调用者先脱敏。

该脚本只做结构与引用一致性检查，不判断 `limitations` 的内容语义，也不随安装的 Skill 发布；安装后由 Agent 按 Skill 参考自查并在结论中列出 `limitations`。输出分开标注 `structureValidation`、`verification: NOT_PERFORMED` 和 app／skill 的 `reportedCounts`。结构有效、报告合并成功、退出码 0 都不是运行时 PASS；独立核对实际原生记录和业务事实后另给验证结论。工具支持接入前无身份的 BLOCKED／NOT_RUN 声明，不要求捏造 PID/page。

## 7. 验证状态

接入模板格式／参数及辅助脚本使用正反向测试检查；模板示例基于已核对版本，使用前按实际安装版本调整。2026-12-06 已在专用 Codex／Windows 聊天实际注册 UI、diagnostic 及提供方拒绝对照：两组真实添加／搜索、诊断求值／reload、项目与临时目录截图、roots 外路径和 JavaScript URL 拒绝均取得独立证据。详细范围见 [权限配置真实验收](access-profile-validation.md)。

**人工审批没有验证成功**：实际会话为 `never`，配置保持 `prompt`，但没有出现人工审批，不能把配置存在当成强制确认。DevTools UI 旁路、同一 server 的热切换、Claude Code 运行时验收及其他宿主场景未运行。本会话（2026-12-15）DSH（DeepSeek Harness）宿主已完成 healthy 真实 Agent 场景；其他 DSH 场景尚未验证。本次不继承旧 20 项的其他能力，也不声明全局／进程沙箱。

2026-12-06 的本地工程验证：

- Codex 模板实际解析为 TOML，Claude Code 模板实际解析为 JSON，DSH 模板按 profile `cordis.patch.yml` 的 YAML 片段检查关键字段；路径含空格时参数未被拆散。
- 当时（2026-12-06）核对的是 11 项 UI 白名单与当时安装的 MCP 实际 `tools/list` 一致；当前 17 项模板是已核对版本的示例，工具名称按该版本上游 tool-reference 核对，未做整体实测（见 [接入模板](../skill/electron-runtime-debug/references/mcp-setup.md)）。新版本新增工具（如 DevTools comments／`open_devtools`）须按实际安装版本 `--help` 与 `tools/list` 核对后再决定是否加入；名称一致不证明新权限策略已生效。
- 包／全量单元测试 99 passed、0 failed、0 cancelled、0 skipped；32 份 JavaScript 语法检查、Skill 基础检查和 manifest 检查通过。
- 新脚本的 CLI 正反向执行使用隔离文件夹／数据；未执行提供方、连接端点、修改宿主配置或运行模型。

3.0.3 的版本选择策略修订当时仅在本地准备（历史快照）；本地检查和旧提交的 CI 不代表新版本已发布或完成跨版本真实验收。同版本源码修改不能冒充正式发布归档的原字节。版本、manifest、归档、真实新配置验收、平台扫描／发布状态及授权分别核验，不覆盖旧发布快照。
