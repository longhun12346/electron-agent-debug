# 启动入口与运行代次

## 沿用项目自己的命令

先读 package.json、项目 README 和开发脚本，确认应用是否已经运行、是谁启动的、本次行为如何触发。
只在原入口支持的地方补调试参数。不得为获得端口改成自己 build 后跑另一份 Electron/Node、复制入口脚本或起第二个 Chrome。

需要的入口按范围提供：

- main：项目实际 Node Inspector 地址。
- renderer：Electron 实际 browser CDP 地址。
- utility：业务进程 serviceName/PID，以及已开的或项目已选定的 inspect port。

端口不固定、不猜测、不整机扫描。可以读取匹配实例的命令行、启动日志或配置，报告时遮挡敏感参数。
main Inspector 与 renderer browserUrl 是两个入口；连接一侧成功不证明另一侧可用。

## 参数传不进去时

按低影响到高影响处理：

1. 项目文档已提供的调试入口。
2. 启动工具已支持的参数/仅当前命令环境变量。
3. 必须改项目配置时说明具体改动并征求同意。
4. 无可行入口则 `BLOCKED`，不自创启动方式。

electron-vite 的已有开发入口可采用 `dev --inspect <I> --remoteDebuggingPort <R>`；项目脚本包裹它时，应先核对工具版本与参数透传。需要时使用其已有 `V8_INSPECTOR_PORT` / `REMOTE_DEBUGGING_PORT`，仅作用于当前启动，不写全局环境。

其他工具按各自版本的官方文档和项目配置核对，不把 electron-vite 的拼写复制过去。
启动前检查当前命令的 `ELECTRON_RUN_AS_NODE`：Electron 宿主可能继承它，导致应用按 Node 运行而不建窗口；只在本次启动环境中清除，不修改全局设置。

保持启动终端或项目已有日志。连接之后无法补回的启动输出，不能用后续“没有 error”替代。

## 代码变化后的处理

- 优先观察既有 HMR/自动重启，避免同时手动重启。
- renderer 变化按项目机制热更新或 reload；preload 至少 reload，拿不准时用原入口重启。
- main 变化需要重启或确认开发工具已重启。记录新 PID，重新连接 CLI。
- 每次变化核对调试参数仍生效、实际端口是否改变；端口不变也不意味着旧进程还在。
- 原生调试器持有旧 PID 时，连接/符号/断点状态也要重新确认。

新运行代次必须重新记录 main/utility PID、renderer page 与消息边界。旧 stdout、旧 Inspector console、旧 uid 不能成为新回归的证据。

停止/重启用户已有实例、改变调试配置或激活 utility Inspector 均要有授权；只清理自己本次启动且身份已核对的进程，不按名称杀整个 Electron/Node 集合。
