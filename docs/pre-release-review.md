# 3.0 提交前差异审查

日期：2026-12-05。范围：本地工作区的实现、原有修复迁移、验收门禁和 CI/发布配置；不包含提交、推送、远端 CI 或发布。下表文件位置均为当时（2026-12-05）行号，相关文件已在 3.0.7 工作树改动，行号可能已变化。

**Done：发现的 5 组问题已修复，声明范围内的检查通过。** 当前可进入提交与 Draft PR 阶段，但不以此替代远端 CI 或扩展平台验收。

## 1. 发现与修复

| 编号 | 级别与位置（当时行号） | 问题、修法与验证 |
| --- | --- | --- |
| R1 | P1 — `examples/host-e2e/scenarios.mjs:75` | PID 使用字符串包含，实际 101 能冒充预期 10，输入回显中的预期 PID 也可放行。改为识别完整数值/JSON 返回行；新增两个反例，保存的真实 Node CLI 记录仍通过。 |
| R2 | P1 — `examples/host-e2e/scenarios.mjs:85`；`examples/vue-vite-app/verification.mjs:5,27,79,116,124,141` | 任意旧快照、其他页面的输入/搜索、点击后的输入、其他页面 console 或未被查询记录支持的 preload/listener/utility 字段可能被接受。改为本页最新快照、正确控件、操作顺序/边界与实际查询记录匹配；对应反例先失败后通过，真实回归仍通过。 |
| R3 | P2 — `examples/host-e2e/scenarios.mjs:51`；`examples/host-e2e/mcp-trace.mjs:15` | 全局 ID map 将复用 ID 的后一个响应串入前一次调用；逐 chunk UTF-8 解码可能损坏中文。改为按请求/响应顺序关联和流式解码，未结束的行标为 malformed；用复用 ID、旧响应和实际分块字节回显测试验证。转发字节未改写。 |
| R4 | P2 — `skill/electron-runtime-debug/references/renderer.md:50`；`skill/electron-runtime-debug/references/troubleshooting.md:11` | 原修复对“截图等待画面”与“快照/求值阻塞”的区分、清日志不关闭对话框及旧状态不能归因，迁移后不够明确。已补充决策边界，并明确不继承旧 MCP 的实现保证。 |
| R5 | P2 — `examples/host-e2e/smoke.mjs:25,73` | 超时/启动异常可能发生在诊断落盘之前，串行清理失败还可能跳过应用停止。改为失败路径也保存诊断、分阶段收集清理结果；UTF-8 流正确解码，截断事件仅作诊断、不计通过。实际缺失宿主可执行文件测试正确失败、诊断存在、案例启动器无残留；没有调用模型。 |

新增 14 项测试不是新业务场景计数；包括两个验证器的错误放行反例、响应关联和字节流检查。

## 2. 既有未提交修复的承接

查了 `tmp/orchestration-refactor/preexisting.patch` 的 14 个差异段，并对照当前 Skill、验证器和案例。不是仅凭补丁已保存就认为修复已承接。

| 原修复内容 | 3.0 的承接与边界 |
| --- | --- |
| 截图隐藏/最小化、对话框与页面无响应的不同 hint | `renderer.md` / `troubleshooting.md` 明确区分截图与其他请求；先确认正确窗口、当前暂停/阻塞状态，不盲目恢复或 reload。 |
| 对话框事件被清理/淘汰后，真实阻塞状态仍有效 | 指引明确清日志不等于关闭对话框；以当前目标的新观察或用户确认判断。自有自动跟踪不再提供，已列在迁移说明。 |
| 旧连接的 dialog 记录不能解释新 timeout | 当前连接/运行代次与新证据规则保留；没有把旧 seq/map 实现迁成假兼容层。 |
| `dialogs.ts` / `event-buffer.ts` / `diagnostic-session.ts` 的状态与保留逻辑 | 属于已明确放弃的自有服务实现；不恢复源码，不宣称外部工具提供相同代码级保证。 |
| `inspector.ts` / `interaction.ts` / `targets/output.ts` 的请求分类与错误提示 | 诊断原则进入 Skill；输入、快照、截图由外部工具执行，按实际错误和状态判断。 |
| 旧 TS 测试、旧 inspection alert 场景与生成 runtime | 原契约专属实现已删除，保留重构前补丁用于恢复；新验证器拒绝伪证据，并实际覆盖声明的 14 项运行矩阵。 |

**未覆盖**：新工具组合下隐藏/最小化截图、JS/native 对话框及清日志后的阻塞恢复，没有作为本次 14 项矩阵运行。文档承接不等于这些行为已端到端验证；如要公开承诺完整覆盖，应先补该专项。

## 3. 旧入口与发布链路

- 当前根 package/lock、Skill VERSION/manifest、插件身份一致，版本为 3.0.0，root 无第三方依赖，包不含服务或客户端。
- 旧 src、runtime、launcher、TS/helper/tsconfig 已删除；剩余旧工具名称只在历史、迁移说明或拒绝测试中，不作为当前执行入口。
- README 明确本分支尚未发布，安装命令不冒充已发布 3.0；插件不自动注册 MCP。
- 查了 `.github/workflows/ci.yml` / `release.yml`：说明包检查与 Windows 官方工具脚本回归分开，不调用付费模型；发布检查 tag/manifest、归档重现与证明文件。
- 用只读 `gh api` 核对已固定的 checkout/setup-node/attest action 源码与证明 `bundle-path`，以及仓库可见性。未发现静态引用或产物路径阻断；这不证明 GitHub 执行权限、远端安装或实际发布已成功。
- 独立 CLI 自动入口仍只 healthy；完整应用内矩阵是人工校准，二者没有合并成“全自动覆盖”。

## 4. 验证结果与未运行

| 检查 | 结果 |
| --- | --- |
| build/check、完整单元/包/文档与错误证据测试 | 58 passed、0 failed、0 skipped |
| JavaScript 语法检查 | 25 个文件通过；不是 TS 类型检查 |
| Skill Creator 校验、差异空白检查 | passed |
| 本轮官方工具真实回归 | 14 项整轮通过；随后对 preload/silent-send/utility 的末次门禁改动再做 3 项复验，不累加成 17 个场景 |
| 缺失 CLI 宿主的失败路径 | 预期失败被正确拒绝，诊断保存，案例启动器无残留 |
| 原始真实 Agent 记录复核 | 复用 2026-12-05 的 14 项原生工具/数据证据，较严格的 healthy 验证器和独立审计仍通过；本轮没有重新调用模型 |

新增/加严负向测试的 red 阶段共复现 14 处错误放行失败，修复后通过；没有把它隐藏成“一直全绿”。

未运行：远端 CI/发布、独立 CLI 的真实 Agent 正向重试、其他平台/宿主、隐藏窗口/对话框专项、native 现场与外部项目业务验收。原独立 CLI 的 provisioning 失败没有重跑或改写为通过。

本文件记录提交前审查：当时未暂存、提交、推送或发布；未新增依赖、修改全局配置、共享指令或创建新聊天。后续用户已确认授权本地提交、分支推送和 Draft PR，不包含合并 main 或发布。
