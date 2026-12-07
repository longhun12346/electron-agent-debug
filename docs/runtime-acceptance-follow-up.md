# 运行时验收后续：保留故障，收敛证据缺口

核验日期：2026-12-06。范围：本机 Windows、正式 Skill 3.0.1 的新会话 20 项矩阵及其后续取证；不是新一轮真实 Agent 校准。

本文件保留“负向故障／查询退出”阶段的决定和 71 项工程检查快照；后续获授权的接入模板、权限说明及统一证据增强另见 [当前接入与验证状态](integration.md)，不将后续结果倒填成旧阶段已执行。

## 处理决定

- 保留七项预设故障夹具及“应用 FAIL／诊断 PASS”两层结果，不修改其故障分支或损坏数据。
- 不修改 Skill 指令包、官方 Node CLI 或 Chrome DevTools MCP；没有证据要求为这七项失败发布修复版本。
- 只补强宿主验收提示词、说明、wiretap 时间记录及对应单元测试。
- 不扩大截图等待时长，不修改审批／全局配置，也不重新安装提供方。

## 隐藏截图：新确认的事实

复用 2026-12-06 新会话第 19 项的原生记录，并补读 `provider.log`、`mcp.jsonl`：

| 观察时间（Asia/Shanghai） | 已观察事实 |
| --- | --- |
| 20:14:18.580 | 提供方记录截图请求，随后在同一毫秒记录 `browser: resolved`。 |
| 约 20:15:18 | 宿主返回 `timed out awaiting tools/call after 60s`，不是提供方返回的 `Page.captureScreenshot` 超时错误。 |
| 20:15:18.587 | 提供方记录 `cancelled: MCP request cancelled by caller`；wiretap 中存在对应请求 ID 129 的 `notifications/cancelled`。 |
| 20:15:41.419 | 恢复所属窗口后，新截图请求进入提供方并成功返回。 |

旧 wiretap 没有观察时间；表中精确时间来自已有提供方日志，取消通知与请求的关联使用同一 `traceSessionId` 和 request ID。该取消请求在保留的 wiretap 中没有对应响应；不能用恢复后的新截图响应填补它。

**已收敛：**宿主的 60 秒等待期限触发，取消通知已发送且被提供方接收。浏览器连接已建立，不能把本次报错误读为提供方的浏览器连接建立超时。

**仍未确认：**隐藏状态下具体在哪个步骤等待、Chrome 是否已经开始截图、底层操作在 60 秒时是否停止。恢复窗口后能截图，只能证明恢复后的新请求可用，不能证明原请求的根因。

固定版本源码交叉核对：

- Chrome DevTools MCP npm 1.15.0 的 `gitHead` 是 `73a2583e5c78860e73e3ec23f30a75463643a307`，不是用上游当前 main 代替安装版本。
- 该版本 `ToolHandler` 在取消时停止等待结果，但正在执行的工作仍占用队列直到完成；它的 60 秒内部期限只用于取得浏览器连接。
- 截图 handler 调用 `page.screenshot(...)`，没有向该调用传入取消信号。不能把 MCP 层取消等同于 Chrome 层的硬取消。
- Codex 配置参考将 `mcp_servers.<id>.tool_timeout_sec` 定义为每个工具调用的等待期限；本次临时配置明确为 60 秒。

因此本次不修改截图实现或超时配置。只有另行取得必要实例／工具授权并复现到具体等待点后，才决定是否报告上游问题；当前不把这个未收敛根因升级为发布阻塞。

## Node CLI：修正验收操作

第 11 项原生 stdin 记录把 post-query 与 `.exit` 一起发送，输出只有命令回显和退出，没有该查询的返回值。Node v24.21.0 的 CLI `exec` 返回运行时求值的异步结果，因此发送了输入不代表结果已经取得。

当前验收提示词和手册要求：

1. 同一持久终端只发送一条查询。
2. 等待该查询的实际返回值和随后出现的新 `debug>`。
3. 取得结果后才能发下一条查询或 `.exit`。
4. 未取得结果时保留缺口；不能把命令回显、退出码 0 或旧 prompt 算作查询成功。

新负向单元测试检查：即使命令／终端已退出，也不能凭“查询后立即退出、无实际结果”的记录证明运行时 PID。它验证证据读取器的拒绝行为，不声称已重新运行 HMR 或真实 Agent。

原第 11 项 HMR 判断仍由相同 `timeOrigin`、实际 live PID／runtime identity 和项目 HMR 输出支撑；不撤销已有充分证据，也不把失败的 post-query 改写成通过。

## wiretap 改动与验证边界

新记录增加 `observedAt`，并保留原 `traceSessionId`、方向和请求／响应内容。协议字节仍原样转发，不新增调试客户端、代理交互、取消逻辑或全局事件序号。

`observedAt` 表示转发进程解析完整记录时的 UTC 观察时间；不证明提供方开始执行、目标副作用完成或取消成功，也不向旧日志补写假时间。

已执行项目检查：

- `node scripts/build-skill.mjs --check`：通过，3.0.1 指令包 11 份文件的 manifest 仍一致。
- `node scripts/run-tests.mjs`：71 passed、0 failed、0 cancelled、0 skipped；与上一命令一起覆盖 `npm test` 的入口。
- `node scripts/check-syntax.mjs`：27 份 JavaScript 文件语法检查通过，对应 `npm run lint`。
- `git diff --check`：通过。

未重新运行模型调用、原生 MCP／Electron 20 项矩阵；旧矩阵与本次工程检查分别报告。没有新版本发布或 Git 提交／推送。

## 官方来源

- [Chrome DevTools MCP 1.15.0 元数据](https://registry.npmjs.org/chrome-devtools-mcp/1.15.0)
- [固定版本 ToolHandler](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/73a2583e5c78860e73e3ec23f30a75463643a307/src/ToolHandler.ts)
- [固定版本截图 handler](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/73a2583e5c78860e73e3ec23f30a75463643a307/src/tools/screenshot.ts)
- [Node v24.21.0 Inspector CLI](https://github.com/nodejs/node/blob/v24.21.0/lib/internal/debugger/inspect_repl.js)
- [Codex 配置参考](https://developers.openai.com/codex/config-reference)
