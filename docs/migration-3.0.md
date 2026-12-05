# 从 2.x 迁移到 3.0

这是架构级不兼容变更，不是更换 Inspector 客户端后保持旧 API。

| 2.x | 3.0 |
| --- | --- |
| 随包 stdio MCP / runtime launcher | 纯说明 Skill，外部工具单独准备 |
| electron_* | 官方 Node CLI + Chrome DevTools MCP 实际 schema |
| 统一 seq / afterSeq / sinceAttach | 每个来源自己的操作边界、运行代次与业务关联 |
| 自动 IPC 包装 | 两侧源码、现成调试定位、项目日志与真实结果 |
| 自有对话框状态跟踪与超时 hint | 外部工具/当前窗口的新观察；清日志不等于关闭对话框，不沿用旧连接的状态归因 |
| 自有输入/快照/截图 | 外部 renderer 工具与真实输入 |
| 服务代码级端点/求值/输出保护 | 明确由宿主/外部工具承担，缺必需保护则 BLOCKED |

## 用户操作

1. 经授权更新 Skill，确认是 instruction-only 包，名称不变。
2. 明确移除/停用旧 `runtime/launch.cjs` MCP 注册；不要默认杀他人正在用的会话。
3. 确认可持续 stdin 的终端和现有 Node。
4. 经授权单独配置 Chrome DevTools MCP，browserUrl 指向项目实际 Electron。
5. 沿用项目入口验证 main PID、renderer page、必要的 utility 与真实回归。
6. 核对旧硬保护是否由当前宿主承担；不能把旧环境变量留着就认为限制还有效。

## 保留与改变

保留原项目入口、正确对象、定位/回归区分、跨进程契约、原生升级与失败判定。
不保留旧工具兼容层、自动安装注册、统一日志缓存/时间线或未验证的平台承诺。

安装包完整性不证明运行时安全或兼容；旧 MCP 的成功记录也不证明新 Agent 流程。
当前验收状态见 [refactor-validation.md](refactor-validation.md)。不自动提交、推送或发布。
