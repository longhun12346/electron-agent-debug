# 本次操作的证据

## 最小证据记录

先明确预期行为，再记录：

- 项目启动入口、运行代次、进程所有权。
- 使用 Node Inspector 时记录 main / utility 的实际 PID、endpoint 与终端会话。
- 使用 renderer 时记录端点及监听进程的归属、当前 pageId、title/URL 与选取依据；未查 Node Inspector 不记为已验证 main。
- 操作前业务状态、各通道自己的日志/消息边界。
- 真实操作或视觉观察方式、操作后的相关结果、未覆盖项。

这是 Agent 的任务记录，不是新的事件缓存服务；不生成跨工具统一 seq，也不将独立编号相减。

## 可合并的操作记录

每次独立操作用一个 `operationId` 分组，保留来源、原始引用和运行代次。操作 ID 是报告标签，**不是自动注入 IPC 的请求 ID**；没有项目自身的关联 ID 时不能据此证明跨进程因果。

下面是结构示例，PID、pageId、终端／call ID 和证据引用都必须替换成实际值。`generation` 来自本次已核对的运行代次；应用没有标记时使用报告中的本地绑定标签并注明，不冒充应用提供的 runId。未知身份时不要填样例值。

```json
{
  "schemaVersion": 1,
  "operationId": "add-task-a",
  "expected": "真实添加一次，并搜索到唯一 task-a",
  "targets": [
    {"id": "main-a", "role": "main", "generation": "run-a", "pid": 101},
    {"id": "renderer-a", "role": "renderer", "generation": "run-a", "pageId": 1}
  ],
  "entries": [
    {
      "id": "main-pid", "source": "node-cli",
      "targetId": "main-a", "generation": "run-a", "sessionId": "terminal-a",
      "nativeRef": "terminal-a:pid-result", "summary": "实际查询得到 main PID 101"
    },
    {
      "id": "ui-input", "source": "chrome-devtools-mcp",
      "targetId": "renderer-a", "generation": "run-a", "callId": "call-a",
      "nativeRef": "call-a", "summary": "真实控件输入 task-a 并点击 Add"
    },
    {
      "id": "stored-task", "source": "storage",
      "targetId": "main-a", "generation": "run-a",
      "nativeRef": "saved-data:task-a", "summary": "独立存储中恰好新增一条 task-a"
    }
  ],
  "correlations": [
    {"from": "ui-input", "to": "stored-task", "basis": "unique-input", "value": "task-a"}
  ],
  "reportedOutcome": {"app": "PASS", "skill": "PASS"},
  "limitations": ["原始引用仍需独立复核"]
}
```

- `source` 可为 `node-cli`、`chrome-devtools-mcp`、`app-log`、`storage` 或 `native-debugger`。Node 证据保留实际 sessionId，MCP 证据保留实际 callId；文件／原生日志用其自己的引用。
- main／utility 目标记录实际 PID；renderer 目标至少有已知 PID 或 pageId。MCP 证据必须有 pageId，原生调试证据必须有 PID；没有页面的原生现场不能捏造 pageId。
- `nativeRef` 只引用必要且已脱敏的原始位置，不复制完整日志、环境、大对象或图片。输入操作记录前先脱敏；结构检查器不识别任意业务秘密。
- 可选 `observedAt` 是带时区的 ISO 观察时间，不是目标执行起止时间。旧记录没有时间就省略，不补造。
- 关联 `basis` 只能声明已有业务 ID（`business-id`）或唯一输入（`unique-input`）；仍需原始证据支持。时间接近、操作 ID 相同或合并成功都不能替代它。
- 同一文件代表一次操作；多个文件合并时操作 ID 不重复。保持输入／来源原顺序，不制造一个全局执行序列。
- `reportedOutcome` 分别使用 `PASS`、`FAIL`、`BLOCKED`、`SKIPPED` 或 `NOT_RUN`。跳过不等于未运行或通过，`SKIPPED` 必须在 limitations 说明条件。
- 只要 `reportedOutcome` 任一项为 `BLOCKED`、`SKIPPED` 或 `NOT_RUN`，或 `targets` 为空，必须至少有一条非空 `limitations` 说明缺少的信息；接入前缺少身份时可令 `targets`、`entries`、`correlations` 为空，不能为通过结构校验捏造 PID/page。
- 声明 `app` 或 `skill` 为 `PASS` 或 `FAIL` 时，`entries` 至少需要一条证据；空条目只适用于 `BLOCKED`、`SKIPPED`、`NOT_RUN`，否则结构校验拒绝。
- 同一 `operationId` 的 `targets` 若混用多个 `generation`，`limitations` 中至少要有一条同时包含该 operation 出现过的每一个 `generation` 标识并说明跨代次原因；只写与代次标识无关的通用说明不算，结构校验会拒绝。

仓库可选的离线报告脚本只做结构与引用一致性检查，不判断 `limitations` 的内容语义，不读取 `nativeRef`、不执行工具，也不判定实际 PASS。`reportedOutcome` 始终是报告者的声明；独立审查实际原生记录、业务事实和限制后，才能给出验证结论。该脚本不随安装的 Skill 发布；安装后由 Agent 自查并在结论中列出 `limitations`。

## 按验收范围给结论

评审中的源码/契约证明、单测/mock 和运行时观察分别引用。源码已明确证明的缺陷不要求强行实机复现；mock 只证明所构造输入与假设下的行为，不能改写为实际应用已复现。依赖缺失或附加受限时保留已成立的静态结论，并说明哪些运行时假设尚未核验。

| 声明范围 | 可支持 PASS 的证据 | 不随之通过的范围 |
| --- | --- | --- |
| 工具接入 | 指定工具的原生调用和实际目标/返回结果 | 未执行的交互及业务流程 |
| 视觉布局 | 当前真实渲染、截图、定向指标与事先明确的期望/容差 | 登录/卸载、触发条件、其他 OS 或逐像素一致 |
| 交互/业务 | 真实控件操作与独立可观察的业务结果 | 其他流程、平台或完整发布验收 |
| 状态恢复/环境收尾 | 恢复检查、自己的调试会话退出及约定资源状态 | 不能由截图或测试通过推导全部清理完成 |

视觉 fixture 在 `expected`、证据 `summary` 和 `limitations` 中写明临时展示、实际 OS/模拟分支、语言和未执行的业务；恢复结果另留原始引用。使用现有记录字段，不把工具成功消息或合并脚本退出码当验收。不同范围需要独立结论时使用不同 `operationId`，不要合并成一个无范围的 PASS。

### 视觉结论不得超过取证范围

- 复现前明确用户所指的现象、位置和触发时段。例如是整条底边还是局部、只在冷启动出现还是持续存在。能从描述或已有证据确定就不追问；会改变取样方案且无法确定时才澄清。顺带发现的纹理延迟等现象另报，不替代原问题。
- 写「不存在」或「已消除」前，说明横向／纵向区域和时间窗口为何足以覆盖缺陷；瞬时问题说明实际录到的起点及缺帧限制。单列、单帧或 attach 后才开始的录制，只能得出对应采样范围内的结论。覆盖不足时写「在已检查范围未观察到」，并列出未覆盖部分。
- 设计稿返回的渐变/CSS 字符串和实际应用的声明值只用于定位；以对齐尺寸、DPR、背景及状态的导出图或实际渲染作视觉对照。阴影、透明度、渐变等差异必须给出能观察或测量的像素、范围或容差，不能从声明值的差异直接推出可见差异，也不能把没有测到当成等价。

指定工具链未接入时，其结果仍为 BLOCKED/NOT_RUN；其他获准路线的观察另记来源，不能回填原路线。全仓测试失败与定向视觉通过可以同时存在；没有修改前基线或归因证据时，不说失败全是旧问题。passed、failed、skipped、未运行及跳过条件分别报告。

## 因果，而不是时间接近

优先已有请求 ID、唯一业务输入、文件/列表变化或返回值。时间戳只辅助排查；不能据此断言 main 和 renderer 是同一次请求。

例如一次真实“添加任务”：

1. 读两侧源码确认桥接方法、channel、handler 和返回形状。
2. 记录当前列表/文件状态及日志边界。
3. 用当前页面快照里的 uid 输入唯一任务标题，真实点击 Add。
4. 等待该标题的实际出现，核对列表/存储结果。
5. 需要确认调用链时读 main 的新输出/断点状态；涉及 utility 则读正确 PID 的索引/返回状态。

只有页面按钮被点击、工具成功消息或过去的 IPC error 都不够。修复后旧 error 仍可能重放；新结果成功与根因尚未确认可以分别报告。

## 各类问题需要什么

| 范围 | 有效证据 | 不能替代它的东西 |
| --- | --- | --- |
| main 启动/窗口 | 启动输出、退出原因或实际 BrowserWindow 状态 | renderer 端口接不上 |
| renderer 交互/业务 | 操作后的页面状态、业务结果与相关异常 | 无 console error、只读静态截图 |
| renderer 视觉 | 当前页面/组件截图、定向指标与明确期望；fixture 单列 | 工具返回成功、把展示分支当实际业务/平台 |
| preload/bridge | 实际 preload/导出、页面 API、相关加载错误 | 页面对象存在就断言所有方法正确 |
| IPC invoke | 两侧源码、实际调用后返回/错误与业务结果 | 只读 handler 名字或直接调用桥接写 API |
| IPC send 无响应 | 真实触发、两侧 channel/订阅、必要时 main listenerCount | 单次 timeout、没有错误日志 |
| utility | 正确 service/PID，实际索引/任务状态与调用结果 | main 在线、任意 Node 会话求值成功 |
| 原生对话框 | 用户完成正确操作并确认，再核对业务结果 | 浏览器 JS dialog 工具“处理成功” |
| 崩溃/退出 | 退出码/原因、崩溃前输出、恢复后的新实例 | 把断开的连接自行当业务崩溃 |

IPC send 的 listenerCount 只用于源码已确认的 send channel，不能拿它判断 `ipcMain.handle` 的 invoke 注册。
缺日志时用现成断点、必要的定点观察或项目已有测试；临时插桩/改业务代码必须属于授权范围，不自动包装全部 IPC。

## 暂停、恢复与旧对象

暂停时看到的是定位现场。恢复后重新建立操作边界，再做真实业务操作；不能在暂停帧里“返回期望值”就报告 PASS。

重启、窗口替换、页面重建与工具重连会使 PID、pageId、uid、对象引用或日志边界失效。重新核对，不把旧引用失败归成新业务 bug。
缺必要观察时报告 BLOCKED；若 main 输出已明确证明窗口创建失败，则没有 renderer page 是已观察的结果，不必强行造页面。

## 结论与清理

分别报告预期行为是否满足、根因是否确认、工具/权限是否缺失。

- 创建临时配置、展示 fixture 或启动实例时记录所有权、原状态及保留/清理约定；已有用户实例或共享 MCP 不因本次验收结束而停止。
- 结束前恢复自己造成的暂停、展示绑定/ref 与窗口状态并核对结果，再退出自己的 Node/native 调试会话。调试会话退出不等于应用退出，fixture 恢复也不等于临时配置已删除。
- 仅对本次创建、身份与路径已核对且获准清理的资源操作，应用优先走项目正常退出入口。不按进程名批量终止，不删除已被用户修改或仍供后续任务使用的配置；保留必要的脱敏证据。
- 清理被运行时策略拒绝时不拆分、换入口或转交其他执行器绕过。对受影响资源做权限内只读复核，单列已恢复、已退出、保留/未清理项及所需获准动作；不要重试相同拒绝，也不要把局部清理缺口升级为已完成视觉/业务证据失效。
