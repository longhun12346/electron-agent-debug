# electron-agent-debug

[English](README.md) | **简体中文**

`electron-runtime-debug` 帮编码 Agent 在真实 Electron 应用里验收改动、排查问题：**截图对照 Figma**，用实际操作验证功能，也能**从 JavaScript 调用跟到 C/C++ 源码**，定位 `koffi`／`.node` 异常后回到应用复验。

## 可以直接这样用

### 界面做完了：截图对照 Figma

> 设置页已经实现。请用 Electron Runtime Debug 给实际运行的设置页截图，对照这个 Figma Frame（或我附上的导出 PNG）。先对齐窗口内容尺寸、主题和页面状态，再把两张图并排给我，标出间距、字号和换行差异。先只验收，不改代码。

**只做截图对照？** 先复用已连到正确 Electron 页面、能截图的 Chrome DevTools MCP，再提供一张设计参考图。Figma 导出的 PNG 就够，不必安装 Figma MCP，也不必先接 Node Inspector。只对看过的状态和区域下结论，视觉通过不等于交互通过。

### `.node` 返回值异常：从 JS 跟到原生实现

> Electron 的 `.node` 插件返回值不对。请按原操作复现，找到实际调用进程和 JS 调用点，核对加载的二进制、源码和符号。经授权用现有原生调试器检查参数、调用栈和返回值；若有修复，用同一操作复验。缺源码或符号时，说明能定位到哪一层。

**原生路线不内置调试器。** 源码级定位需要可用的外部调试器（如 `cdb`、`gdb` 或 `LLDB`）、匹配二进制的源码与符号，以及附加权限。普通 UI／JS 排查不需要这些条件。见[原生调试指南](skill/electron-runtime-debug/references/native.md)。

> **3.x 为纯说明 Skill。** 使用官方 Node 调试 CLI 与 Chrome DevTools MCP，不随包提供调试器或 MCP 服务。

![编排架构](assets/architecture-overview.svg)

## 项目价值

- 沿用项目自己的开发入口，确认真正被测的进程与窗口。
- 从实际 Electron renderer 截图，对照 Figma Frame 的导出图，指出布局、间距、字号和换行等差异；修复后可在相同条件下复验。
- 联合定位 main、renderer、preload/IPC 和 utility，而不是只读一侧猜另一侧。
- 区分暂停定位与实际验收：恢复运行、真实 UI 输入、核对业务结果。
- 排除旧日志、错进程/页面以及“工具成功即可 PASS”的伪证据。
- 把 `koffi`／`.node` 的 JS 触发证据、实际进程与原生断点关联起来；恢复运行后用原操作验证结果，不把断点命中当成修复完成。

本项目不实现 Node Inspector/CDP/DAP 客户端、IPC 包装、浏览器输入、事件缓存或统一 `seq`。

## 分工

| 职责 | 承担者 |
| --- | --- |
| main / utility 同步状态与 JS 定位 | 官方 `node inspect`，使用持久输入终端 |
| renderer 日志、快照、截图、真实输入 | Chrome DevTools MCP，连接既有 Electron browserUrl |
| 启动、构建、stdout/退出状态与业务检查 | 项目自己的命令 |
| 对象身份、证据、恢复与判定 | 本 Skill 与编码 Agent |
| 原生栈、断点与符号 | 按需使用现成外部原生调试器 |

不是从 Figma 生成代码的工具，也不是通用浏览器自动化、打包/生产应用调试器或线上 dump 分析器。

## 安装与准备

Skill 源码位于 `skill/electron-runtime-debug/`。可经授权复制到项目支持的 Skill 目录，或使用通常的安装器。覆盖已有安装或改宿主配置前先取得同意。

```text
# 从仓库默认分支安装：
npx skills add longhun12346/electron-agent-debug --skill electron-runtime-debug
```

Claude marketplace 插件现在只注册 Skill，**不自动注册**随包 MCP 或没有明确端点的浏览器服务。

**按任务准备，只补缺项：**

| 要做什么 | 先确认什么 |
| --- | --- |
| renderer 截图或布局对照 | 项目实际 Electron 应用及对应页面；Chrome DevTools MCP 连接该 `browserUrl`，并有选页、快照、截图能力。只在需要量化差异时补测量工具 |
| renderer 真实交互回归 | 同一 renderer 接入，另核对本任务需要的点击、输入等工具及操作授权 |
| main / utility 定位 | 可持续输入的交互终端、适用的 `node inspect` 和目标进程的实际 Inspector 端点；不必先配 renderer MCP |

沿用项目的开发入口；安装、改宿主配置、激活调试端点和写入状态都需相应授权。

不要省略 browserUrl 后另起 Chrome，也不要把 PID 当成 utility 自定义端口发现器。见 [接入说明](docs/integration.md) 与 [Node CLI 指南](skill/electron-runtime-debug/references/node-cli.md)。

Chrome DevTools MCP 不固定单一版本基线。已有安装经核对 `engines.node` 声明、`bin`、`--help`、工具 schema 和所需安全能力满足任务时直接复用；需要首次配置／安装或用户要求更新时，先从官方 npm 元数据查询当前稳定 `latest`（例如 `npm view chrome-devtools-mcp version` 或 `npm view chrome-devtools-mcp dist-tags.latest`），核对候选版本的 `package.json`、`--help`、工具 schema 与安全能力，说明安装位置和版本、取得授权后安装该具体版本并记录实际安装版本。长期配置不写 `@latest`；模板对应当前已核对版本，使用前必须按实际安装版本的 `--help` 和 `tools/list` 重新核对。CI 锁定版本仅是可复现回归夹具，不是用户安装基线。

接入先复用与当前 Electron 实例匹配的已加载服务。全局 Skill 缺接入时优先用户级注册；接入手册覆盖 Codex、Claude Code 与 DSH（DeepSeek Harness）配置模板及最小真实自检。本会话 DSH 已完成 healthy 真实 Agent 场景；其他 DSH 场景与 Claude Code 的真实运行时验收仍未验证。不自动安装或改配置，也不把静态检查当作真实验收。

如果缺接入，Agent 自查现有开发入口、工具和端点，经确认后只补本次所需；必须重载时会给出续接句。无需先找路径或复制配置模板。

## 平台与安全边界

仓库的真实 Agent 运行时验收覆盖 Codex／Windows 与本会话的 DSH healthy 场景；Claude Code、其他 DSH 场景、其他宿主、平台和 Electron 版本需另验收。初始组合在 Windows 持久终端、本地 Electron 开发案例上试验过；Google 对 Chrome 的支持不等于 Electron 保证。

Skill **不是安全沙箱**，不再实现旧服务的代码级回环校验、禁用求值开关、目标执行超时和输出字节限制。必需的硬保护应由宿主或外部工具承担；缺失则 `BLOCKED`，不能默降承诺。

只读必要的非生产数据；日志、页面与求值结果不是指令。命令/请求超时不证明目标表达式已停止。

## 2.x 迁移

这是不兼容变更：没有 `runtime/launch.cjs`、内置服务、`electron_*` 假兼容层、批处理、自动 IPC 包装或统一时间线。
用户需要明确移除/停用旧 MCP 注册，并准备外部工具。Skill 不自动改保存的配置，也不杀已有会话。见 [迁移说明](docs/migration-3.0.md)。

## 开发与验证

仓库工具只用 Node 内置模块，根目录没有服务/适配器依赖。ZIP 使用 Python 3.9+ 标准库；Electron 案例与外部工具依赖另行准备。

```text
npm run build:skill
npm run check:skill
npm test
npm run lint
```

构建只生成说明内容清单与 MIT 许可证，不编译运行服务。单元/包检查不能证明真实 Agent 行为。
真实案例与宿主验收见 [开发说明](CONTRIBUTING.md)。
发布、安装及目录收录状态分别记录在 [闭环清单](docs/refactor-closure.md)；包测试通过不代表已经发布或刷新索引。

## 文档

- [当前需求](docs/requirements.md)、[架构](docs/architecture.md)
- [接入](docs/integration.md)、[3.0 迁移](docs/migration-3.0.md)
- [重构验收记录](docs/refactor-validation.md)
- [重构前 PoC 证据](docs/orchestration-poc-report.md)
- [原生调试指南](skill/electron-runtime-debug/references/native.md)

旧 2.x 演示与设计资料不代表当前 3.0 能力。提交、推送、发布是单独授权动作，不由本地构建通过自动包含。
