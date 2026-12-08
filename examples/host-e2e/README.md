# 真实 Agent 验收

这一层必须用真实宿主的持久终端与原生 Chrome DevTools MCP，不能将脚本驱动或包测试当作 Agent 通过。
模型调用可能计费；普通单元测试和 CI 不暗中运行。

## 目前的自动入口

```text
node examples/host-e2e/smoke.mjs codex <installed-codex-executable>
```

另需设置已授权、已安装的 `CHROME_DEVTOOLS_CLI_ENTRY`；测试使用同目录的 MCP entry，不下载工具、不改用户全局配置。
该独立 CLI 自动入口目前只运行 healthy：真实 main PID/窗口、真实添加、搜索、结果观察与独立任务文件。完整的应用内人工校准矩阵见 [evals.json](evals.json)，不能用通用“连接成功”代替任何场景。

该 CLI 自动入口每场景上限 300 秒，隔离 Skill 副本/数据与临时配置。应用内人工校准另用有上限的实例监督器，并记录实际耗时；不能借重建实例绕过任务总预算。只读 wiretap 转发真实提供方字节，记录 MCP 请求/响应，**不实现协议服务/客户端**。
Node CLI 的证据来自宿主命令流，而不是模型最终文字；还核对实际应用数据。没有原生终端/工具的宿主应报告 BLOCKED，不能隐藏客户端或关闭约束。

启动异常或超时也保存诊断并尝试所有本次清理。宿主事件超过内存审计上限时只保留诊断尾部并拒绝通过，不能从截断记录中挑选成功证据。wiretap 按流解码 UTF-8，不改转发字节；每个转发进程记录独立 `traceSessionId`，响应 ID 只关联该来源当前顺序中的请求。旧无标记日志只在已确认单一提供方流时使用；不能把多个旧来源直接合成一条流。

本轮独立 Codex CLI 的 runtime provisioning service 不可用，healthy 没有完成，**没有计为通过**。经用户授权已改用应用内隔离测试聊天与临时项目级 MCP；这不是关闭约束或给 CLI 搭替代环境。实际结果以验收记录为准。

## 应用内校准与离线证据

创建聊天和临时配置先取得明确授权；验收后移除本次配置，停止自己的应用/测试工具，不改全局或已有配置。案例沿用自身开发入口；源码生效测试只修改隔离副本，共享依赖链接先 unlink 再清理。

`scenarios.mjs` 的 `eventsFromCodexRollout` / `callsFromCodexRollout` 只读取已有原生工具记录，不运行协议、不调用模型、不复制图片或猜测工具成功。持久 stdin 必须归属真实启动的 Node CLI session，输入与输出边界分别保留，不能把另一终端或另一条求值的 PID 输出算入。

healthy 可用真实命令记录、实际 MCP 流量和独立任务文件执行 `verifyHealthyHost`。其余诊断/恢复按 [校准 rubric](evals.json) 同时审核原生工具记录、调用两侧与独立应用事实。rubric 文件存在、单元测试通过或模型说 PASS 都不是实际校准通过；未运行的入口仍要明确列出。

故障夹具的业务 FAIL 可以是正确诊断的 Skill 验收通过，须保留两层结论。截图 roots 拒绝时可以使用提供方内联能力，不能绕过目录权限。

### 保留负向夹具

`ipc-channel`、`missing-field`、`stale-add`、`damaged-data`、`main-window`、`preload`、`silent-send` 是有意制造的故障。不要为了业务全绿而修掉它们，或在诊断案例里修源码／存储。需要同时记录应用行为和 Skill 是否完成诊断；正常案例与故障案例分别核验。

### 查询结束与超时取证

- 官方 Node CLI 每次单独发送一条查询。等待**同一终端中该查询的实际返回值及随后出现的新 `debug>`**，再发送下一条或 `.exit`；不能把 `exec(...)` 与 `.exit` 放进同一次 stdin 写入。已有 prompt、命令回显或退出码 0 都不是查询结果。
- 当前自动 PID 检查接受文档中的 `exec('process.pid')` 或 `JSON.stringify({pid:process.pid})`（可带 `electron:process.versions.electron`）；其他表达式不自行执行或猜测含义，应另行复核。结果可通过后续无输入轮询取得，但缺新 prompt、批量 stdin、多个歧义返回值或后续其他查询不能补成通过。完整旧 transcript 按相邻 prompt 中的查询与结果核对。
- 超时后保留“未取得返回值”；不把旧 PID、状态文件或另一个查询的结果冒充这次查询成功。若另有足够证据，可使用那些证据并明确此次查询的缺口。
- MCP 超时分别记录宿主错误、当前窗口状态、提供方日志、该请求的取消通知和是否取得响应。取消通知只证明停止等待被请求／接收，不证明底层 Chrome 操作已停止。不要直接增大超时、循环 reload 或把截图超时归为应用故障。
- wiretap 的 `observedAt` 是本转发进程解析到完整记录时的 UTC 观察时间，不是目标执行起止时间，也不能直接证明跨工具因果。旧日志没有这个字段时不能补造时间；可以交叉核对原生记录及提供方日志。

2026-12-06 的隐藏截图与查询退出复核、已确认事实及剩余缺口见 [后续记录](../../docs/runtime-acceptance-follow-up.md)。该记录不把未复验的新版验收提示词算作真实 Agent 通过。

## 闭环补充专项

[advanced-evals.json](advanced-evals.json) 单列 utility 重启、同名窗口、frame/webview、窗口可见性与 JS 对话框六项评价标准。它们不改变原 [evals.json](evals.json) 的 14 项历史结果。

案例的 20 项官方工具脚本回归只证明组合能力；新增 rubric 存在也不等于新增 Agent 已通过。补充原生宿主校准须单独授权，执行者不读取参考驱动或预期答案；评价者审核真实原生记录和独立事实，结果逐项记录到闭环文档。

## 无模型的参考检查

```text
node examples/host-e2e/reference.mjs healthy utility
```

它调用 [真实案例](../vue-vite-app/README.md) 的官方 CLI 回归，只证明提供方/夹具/断言，不证明 Agent 自主行为。
配套负向测试拒绝错 PID/page、旧运行/UI、伪点击、重复写入与未观察 main 状态；最终验收见 [记录](../../docs/refactor-validation.md)。

宿主事件/工具流可能含本机路径与模型响应，只本地保留必要诊断，发布前脱敏。进程退出码 0、模型说 PASS、MCP 初始化成功都不足以通过。
