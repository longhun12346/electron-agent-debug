# 3.0 编排架构

```text
Agent / 宿主
  ├─ 项目既有启动、构建、stdout、退出码和业务测试
  ├─ electron-runtime-debug Skill
  │    └─ 范围判断 → 身份绑定 → 定位 → 恢复 → 真实回归 → 证据判定
  ├─ 官方 node inspect：main / utility，各自持久终端会话
  ├─ Chrome DevTools MCP：当前 Electron browserUrl / page
  └─ 按需 external native debugger：源码 / 符号 / 原生现场
```

## 1. Skill 不承载协议或状态服务

所有运行时连接由外部工具实现。本仓库不提供代理、Node/CDP/DAP 客户端、统一工具 API、IPC 注入包装或事件缓冲。
CLI 文本输出由 Agent 解读，MCP schema 由宿主实际提供；不为统一形状增加适配器。

## 2. 身份与运行代次

Agent 的任务证据记录包含：

- 原项目入口、进程所有权与本次预期。
- main / utility 的真实 PID、endpoint 与各自终端会话。
- renderer pageId、title/URL、选取依据与当前快照 uid。
- 每个通道自己的消息/日志边界，以及真实操作和业务结果。

这不是新增后台状态机。不同编号不比较大小，时间戳不单独证明因果。
重启、窗口替换、reload、崩溃和工具重连后重新发现、核对与记录。

## 3. 调试与验收分离

暂停/断点只证明定位现场，恢复后实际回归才证明修改。
Node CLI 的 Promise/对象预览、Chrome 的点击成功都不是业务完成信号。需要的可观察条件来自项目本身。

## 4. 保护的承担者

Skill 提供权限和取证指引，不是安全执行层。硬限制由宿主/外部工具承担；缺失则明确 BLOCKED。
内容清单只校验包的完整性，不证明来源可信、应用安全或调试执行可取消。

## 5. 仓库工具与案例

- `scripts/build-skill.mjs` 生成说明清单和 MIT notice，不编译 server。
- `scripts/package-skill.py` 验证清单后创建可重现 ZIP，不自动发布。
- 插件只声明 Skill，不预注册没有明确端点的服务。
- examples / tests 是验收材料，不随 Skill 作为运行时依赖，也不能成为 Agent 隐形必经的调试驱动。

参见 [requirements.md](requirements.md)、[integration.md](integration.md) 和 [refactor-validation.md](refactor-validation.md)。
