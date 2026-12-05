# 3.0 开发与验收

本仓库维护编排 Skill，不维护生产 MCP / Inspector / CDP / DAP 实现。示例和验证器不能变成 Skill 隐形依赖。

## 环境与命令

- 仓库脚本只用 Node 内置模块，根目录没有第三方依赖；Node 20.19+。
- ZIP 创建/验证使用 Python 3.9+ 标准库。
- 真实 Electron 案例依赖由自己的 package-lock 管理；Chrome DevTools MCP 固定已选版本，单独安装且需授权。
- 真实 Agent 测试需要可用且已认证的宿主，可能计费；普通测试不得暗中调用模型。

```text
npm run build:skill
npm run check:skill
npm test
npm run lint
```

build 只写清单/LICENSE。lint 是 JavaScript 语法检查，不是 TypeScript 类型检查或运行时验证。
开发迭代运行相关检查；交付运行以上入口与受影响的真实组合，不以单元/打包结果代替 Agent 验收。

## 必须区分的证据层

| 层 | 能证明什么 | 不能证明什么 |
| --- | --- | --- |
| 包/契约测试 | 名称/版本/内容一致、自包含引用、归档重现、缺文件/篡改拒绝 | 调试行为与业务通过 |
| 工具/真实案例 | 官方 CLI/MCP 实际接入、状态、UI、恢复与数据结果 | Agent 能自主选对流程 |
| 真实宿主 | Agent 使用新 Skill 和实际工具取得正确证据 | 所有宿主/平台兼容 |
| 业务/原生 | 项目真实回归、匹配源码/符号的现场 | 只看 JS 猜原生实现 |

不同层的结果分别报告，failed/skipped/未运行单列。不能将调用数作为用例通过数。

## 场景与负向检查

保持覆盖正常输入、main/窗口、renderer 异常、preload/IPC、utility、旧噪声、多窗口、HMR/重启、崩溃和恢复，以及前提缺失。
每个重要门禁配对一个“错误放行就会失败”的负向：错 PID/page、旧证据、未真实操作、暂停代替回归、绕开启动入口、自写客户端。

用案例已有开关和自己的数据目录。改夹具/验收器须证明拒绝错误证据、接受真实正确运行，不能只是改名字让旧测试通过。
脚本化的工具驱动只用于验收，不在 Skill 指引里作为解决宿主能力缺口的默认入口；实际 Agent 必须使用宿主原生终端/MCP。

## 进程与日志

每个可能阻塞的命令有 deadline。先核对本次启动/进程身份再停止，不按 Node/Electron 名称批量杀。
清理目标先验证绝对路径与所有权；只清理本次创建的内容，不误删共享缓存、已有构建目录和其他会话。
失败保留必要的脱敏本地诊断；没有认证/运行服务的宿主应 BLOCKED，不能绕过限制或伪造验证。

## 版本、插件与发布

- package.json、package-lock、Skill VERSION、插件版本与 manifest 要一致。
- Skill 文件新增/修改后重新 build/check；不包含运行服务、原生包或浏览器下载器。
- 平台描述在 [platform-description.md](docs/platform-description.md)，用 `scripts/platform-text.mjs` 导出；该操作不发布。
- 归档由 `scripts/package-skill.py` 创建，实际验证相同输入两次输出一致，拒绝非说明文件/篡改/缺失。
- 发布 workflow 针对明确的 skill-v tag，保留签名/证明流程。提交、推送、建 release、上传、平台刷新均需相应授权。

重构范围与验收门见 [requirements.md](docs/requirements.md)、[orchestration-refactor-plan.md](docs/orchestration-refactor-plan.md) 和 [refactor-validation.md](docs/refactor-validation.md)。
