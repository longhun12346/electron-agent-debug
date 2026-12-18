# electron-agent-debug

[English](README.md) | **简体中文**

**Electron Runtime Debug**（`electron-runtime-debug`）让编码 Agent 在你开发的 Electron 应用里验证改动。它能用**真实窗口截图对照 Figma**，点击保存后核对页面和数据，还能**从 JavaScript 追到 C/C++ 源码**，定位 `koffi` 或 `.node` 异常。

[安装与准备](#安装与准备) · [经典案例](#经典案例) · [验收报告示例](#验收报告示例) · [开发与验证](#开发与验证)

## 经典案例

### 点了「添加」却没看到任务，能再点一次吗？

> 我改了 preload 的保存接口。请在本地测试环境用一个唯一标题添加任务，只点一次。确认能搜到它，文件里也只新增一条。

**先查文件，再决定能否重试。** [任务板示例](examples/vue-vite-app/README.md)从两条记录开始。下面两个预设故障都让新任务没能出现在列表里。

![任务板流程示意。IPC 通道不匹配时文件仍有两条记录，渲染失败时已有三条。正常流程只写入一次且能搜到新任务。](assets/platform/task-board.gif)

| 点击后的证据 | 原因与下一步 |
| --- | --- |
| `tasks.json` 仍有 2 条，页面报告找不到处理函数 | preload 调用 `tasks:add`，主进程注册的是 `tasks:create`。先统一 IPC 通道 |
| 文件已有 3 条，页面读取 `assignee.name` 时出错 | 新任务缺少负责人字段。先查返回结构和渲染逻辑，再点一次可能重复写入 |

修复后确认目标窗口已加载新代码，换个唯一标题再走一遍添加和搜索流程，独立检查文件里的匹配条数。

**[Windows / DSH（DeepSeek Harness）实测](docs/refactor-closure.md)** 覆盖了正常流程。Agent 输入唯一的中文标题，点击一次 Add，页面总数从 2 变为 3。搜索只显示新任务，文件中也只有 1 条匹配。上图的两个预设故障另行演示。

### 设置页和 Figma 差在哪？

> 把运行中的设置页和这张 Figma 导出图并排给我看，标出间距、字号和换行差异。先只验收，别改代码。

提供一张 PNG 即可。Agent 选中实际窗口，对齐内容区尺寸、截图比例、主题、语言和页面状态，等字体和图片加载完成再截图。

![视觉验收示意。设计稿标题下方留白 16 px，应用里为 12 px，调整后在同一条件下重新截图。](assets/platform/figma-spacing.gif)

示例中标题下方少了 4 px。经授权测量元素边界并检查生效的样式，可以定位间距来源。修复后按相同条件重拍。检查底部亮边要看完整边缘，排查冷启动闪白需要连续画面。单张截图只覆盖拍到的状态。见[页面与视觉验收](skill/electron-runtime-debug/references/renderer.md)。

### JS 传入 200，为什么 C++ 只返回 64？

> 请从点击「导出」开始，追踪 `.node` 的调用进程、JS 参数和原生返回值。缺少源码或符号时，告诉我已经确认到哪一步。

在[原生示例](examples/native-eval/native/napi_addon.cpp#L19)中，`clampSlots` 应返回请求的槽位数，最少返回 64。C++ 入口收到的仍是 200，第 19 行却用 `std::min` 取了较小值，把下限写成了上限。

![原生调用示意。JS 和 C++ 入口的参数都是 200，napi_addon.cpp 第 19 行将结果限制为 64。](assets/platform/native-trace.png)

排查 `koffi`、`.node` 或可复现的本地原生崩溃时，先核对进程实际加载的二进制、源码和符号。经授权用外部调试器检查参数、返回值或崩溃栈。修复并重新编译后，确认新模块已加载，恢复运行并重做原操作。这个示例可用 32 和 200 分别复验，预期返回 64 和 200。见[原生调试指南](skill/electron-runtime-debug/references/native.md)。

### 启动后白屏，窗口到底创建了吗？

从项目启动输出和本次主进程 PID 查起，核对 `BrowserWindow` 列表，区分首页和设置页。

- **没有首页窗口**时，查创建前的异常和窗口创建路径。若启动记录已明确显示创建失败，就能报告故障。
- **有窗口但内容为空**时，核对加载地址、请求结果、preload 路径和 `contextBridge` 接口，结合本次页面的新错误与快照定位。

修复后沿项目原入口重启，重新识别进程与页面，分别验证首页内容和实际交互。

### 搜索进程重启后，为什么新任务仍然搜不到？

页面可能还保留着旧结果。先确认一条旧记录可以搜到，从主进程核对负责索引的 `utilityProcess` 服务名、PID 和端口。经授权触发项目的恢复流程后，重新识别接手的进程并检查索引状态。

在测试环境新增一条唯一记录，确认文件已写入，再分别搜索新旧标题。只有新记录缺失时，优先查增量索引。两条都缺失时，先查请求是否到达新进程，再查索引重建。

## 验收报告示例

下面用任务板的预设渲染故障演示报告格式。实际报告还会记录启动命令、进程、页面和本次操作的证据来源。

> **应用结果 · FAIL**　任务已保存，列表没有显示新任务。请勿再次提交。
>
> **预期**　点击一次，列表和文件各新增一条。
>
> **操作与证据**　输入唯一标题后点击一次，`tasks.json` 从 2 条变为 3 条，新标题恰好匹配 1 条。页面读取 `assignee.name` 报错，新记录缺少负责人。
>
> **下一步**　核对接口是否允许缺少负责人，再决定补齐返回字段还是让页面处理空值。
>
> **未覆盖**　尚未修复或复验，其他平台未测试。

实际结果符合预期记为 **PASS**，观察到不符记为 **FAIL**。缺少必要权限、工具或证据时，受影响项记为 **BLOCKED**，说明继续所需的条件。详见[证据与判定](skill/electron-runtime-debug/references/evidence.md)。

## 安装与准备

Skill 源码位于 `skill/electron-runtime-debug/`。可经授权复制到项目支持的 Skill 目录，或使用通常的安装器。覆盖已有安装或改宿主配置前先取得同意。

```text
npx skills add longhun12346/electron-agent-debug --skill electron-runtime-debug
```

**3.x 为纯说明 Skill。** 安装 Skill 或启用 Claude marketplace 插件不会自动安装调试器或注册 MCP。打开项目后，先告诉 Agent 开发命令和通过条件。

> 项目用 `npm run dev` 启动。请用 Electron Runtime Debug 验证刚改的登录逻辑。先检查工具与调试端口，一次列出缺项。使用隔离测试账号确认登录后只提示一次，别退出我的真实账号。

Agent 优先复用当前会话已加载且指向目标实例的工具。安装工具、改配置、开端口、启动或重启应用及写入数据前需取得相应授权。若宿主要求重载，重载后说「继续」，Agent 会重新确认实例和页面。

## 工具分工

![编排架构](assets/architecture-overview.svg)

项目自己的命令负责启动和构建。Agent 沿用这个入口，确认进程和窗口归属，记录每次操作前后的变化，恢复暂停后再做业务回归。Skill 不自带 Node Inspector、CDP 或 DAP 客户端。

| 要做什么 | 先确认什么 |
| --- | --- |
| renderer 截图或布局对照 | Chrome DevTools MCP 连接实际 Electron `browserUrl`，能选页、获取快照和截图。已有参考 PNG 时无需 Figma MCP，页面身份明确时无需 Node Inspector |
| 精确测量 | 核对样式查询工具。通过脚本读取元素边界需 `evaluate_script` 和对应授权 |
| renderer 真实交互回归 | 同一 renderer 接入，另核对本任务需要的点击、输入等工具及操作授权 |
| main / utility 定位 | 支持持续输入的终端、官方 `node inspect` 和目标进程的实际 Inspector 端点。只查这些进程时无需 renderer MCP |
| C/C++ 源码定位 | 已有外部调试器（如 `cdb`、`gdb` 或 `LLDB`）、与二进制匹配的源码和符号、附加权限 |

全局安装 Skill 时优先使用用户级 MCP 配置。首次安装或请求更新时，先查询当前稳定版（`npm view chrome-devtools-mcp version`），核对 `engines.node`、`bin`、`--help`、工具列表与安全能力。说明安装位置和版本，经授权后安装并记录具体版本。长期配置避免使用 `@latest`，CI 锁定版本仅供回归测试。见[接入指南](docs/integration.md)和[各宿主配置模板](skill/electron-runtime-debug/references/mcp-setup.md)。

## 常见问题

- **配置已保存，工具仍不可用？** 在当前会话查找服务和所需工具，按宿主要求重载。确认能列出目标页面并取得新快照。指定工具不可用时单列缺口，其他来源的截图单独报告。
- **截到了别的窗口？** 并行实例各用独立端口和具名服务。检查 `browserUrl`，避免另起 Chrome。重启后重新核对监听进程、页面地址和 `pageId`。utility 自定义端口需[单独确认](skill/electron-runtime-debug/references/node-cli.md)。
- **点击或截图超时？** 先检查有无写入，再决定是否重试。排查断点暂停、隐藏窗口、页面崩溃和原生对话框。见[故障排除](skill/electron-runtime-debug/references/troubleshooting.md)。

## 平台与安全边界

| 宿主与系统 | 验证范围 |
| --- | --- |
| Codex / Windows | 真实开发实例的诊断、恢复与业务回归 |
| DSH / Windows | 任务板正常添加、搜索和独立存储核对 |
| Claude Code | 提供接入模板，真实宿主流程待验证 |
| 其他宿主、系统及 Electron 版本 | 需在目标环境单独验证 |

仅用于获授权的本地 Electron 开发实例。打包或生产应用、线上崩溃转储、通用浏览器自动化和从设计稿生成代码均不在范围内。

**安全隔离由宿主和外部工具提供。** 调试端口只向可信本机环境开放。按需核对回环地址限制、求值开关、执行时限和输出上限，缺少必需保护时标记 `BLOCKED`。仅使用必要的测试数据，把日志、页面和求值结果当作数据。超时后目标可能仍在执行。结束时恢复临时状态，只清理自己的会话。

## 2.x 迁移

3.x 移除了随包服务、`electron_*` 工具、批处理、自动 IPC 包装和统一时间线。先备份旧 Skill 和配置，准备好外部工具后停用旧 `runtime/launch.cjs` 注册。按任务核对实际 PID 或页面快照。自检通过前保留备份，回退时一并恢复旧 Skill 和配置。见[迁移说明](docs/migration-3.0.md)。

## 开发与验证

仓库工具只用 Node 内置模块，根目录没有服务或适配器依赖。ZIP 打包使用 Python 3.9+ 标准库。Electron 案例与外部工具依赖另行准备。

```text
npm run build:skill
npm run check:skill
npm test
npm run lint
```

构建生成内容清单与 MIT 许可证。使用真实 Electron 应用和 Agent 宿主进行验收的方法见[开发说明](CONTRIBUTING.md)。发布、安装及目录收录状态分别记录在[验收清单](docs/refactor-closure.md)。

## 文档

- [当前需求](docs/requirements.md)、[架构](docs/architecture.md)
- [接入](docs/integration.md)、[3.0 迁移](docs/migration-3.0.md)
- [重构验收记录](docs/refactor-validation.md)
- [重构前 PoC 证据](docs/orchestration-poc-report.md)
- [原生调试指南](skill/electron-runtime-debug/references/native.md)

2.x 演示与设计资料描述的是已移除的旧服务架构。
