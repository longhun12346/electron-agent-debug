# 先区分前提缺失与应用故障

| 现象 | 查什么 | 下一步 |
| --- | --- | --- |
| main CLI 连接失败 | 原启动入口、inspect 参数、地址与实际 PID | 修前提或 BLOCKED，不另起裸 Node |
| renderer 没有 page | 正确 browserUrl、main 窗口状态、启动错误 | 窗口创建失败有证据则定位 main；端点缺失则 BLOCKED |
| attach 像成功但对象不对 | runtime PID、页面 title/URL、当前运行代次 | 立即停止操作，重新显式绑定 |
| Node exec 返回 Promise/预览 | 是否仅安排了异步任务、是否读了最终状态 | 用真实回归/日志/最终状态，不把预览当完成 |
| utility PID 激活后仍连不上 | 实际 inspect port、默认 9229 占用、权限 | 显式连接已知端点；未知端口不猜 |
| 截图超时/空白 | BrowserWindow visible/minimized/bounds、原生 dialog | 针对正确窗口处理；不能循环 reload |
| 快照/求值超时 | 当前暂停、阻塞对话框、页面卡住与工具等待机制 | 不直接套用截图的隐藏窗口归因，见 renderer.md |
| screenshot filePath 被拒绝 | 宿主 MCP roots 是否包含目标目录 | 用授权路径/工具内联能力或 BLOCKED，不绕过 |
| 输入成功但 UI 未变化 | 新快照、组件状态、遮罩/disabled、业务回归 | 检查真实输入；受控清空见 renderer.md |
| reload/restart 后旧 uid 失效 | 新 PID/pageId 与页面是否就绪 | 重新发现与快照，重建日志基线 |
| 暂停后 UI/IPC 超时 | JS/native 是否仍停住、是否有未决暂停 | 先恢复，不重发有副作用的调用 |
| 旧错误不断出现 | 历史 console、保留消息、操作前边界 | 重建边界，以本次真实结果判断 |

错误提示本身也可能不适用于当前平台。以实际错误、进程/端点状态和源码为依据，不盲从“先杀某进程”“关闭安全机制”等建议。

两次没有新证据时暂停该排查点，汇报已查范围与明确缺口。命令等待要有 deadline；超时只关闭自己创建且身份已核对的调试会话，不杀用户应用，也不把等待超时说成目标表达式已取消。
