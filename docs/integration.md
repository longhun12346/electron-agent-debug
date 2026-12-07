# 3.0 接入

## 1. 安装 Skill 与准备外部工具是两件事

Skill 源码位于 `skill/electron-runtime-debug/`，归档包含该目录的说明、引用、LICENSE 与 manifest。
它不附带可运行的 MCP；复制/安装 Skill 不会自动使 Chrome DevTools MCP 出现在当前宿主。

安装路径由宿主决定。覆盖已有 Skill、安装外部工具、注册 MCP、改变用户/项目配置前先取得同意。
Claude 插件通过仓库根的 `.claude-plugin/plugin.json` 声明 `./skill/`，只加载 Skill，不默认启动浏览器。

## 2. 分宿主接入，不自动注册

完整且自包含的 [接入模板与最小自检](../skill/electron-runtime-debug/references/mcp-setup.md) 放在安装 Skill 的 references 中：

- Codex：合并项目 `.codex/config.toml` 的指定 MCP 区块。
- Claude Code：合并项目 `.mcp.json`，由宿主确认项目 MCP。
- 默认提供受限 UI 工具集；需要求值／reload 时，经授权增补运行时诊断能力。
- 不覆盖其他 server，不改全局设置，不自动放行整个工具组。

模板使用已安装的 Chrome DevTools MCP 1.15.0 entry。`npx` 会执行、且可能下载第三方代码，不作为无安装授权的接入步骤。Node 范围按该固定版本声明，不使用浮动 latest。

先替换绝对路径和实际 renderer 端口，再按宿主方式加载。静态文件存在、宿主初始化或工具列表可见，分别不等于已绑定正确实例、已取得权限或回归通过。

## 3. 可选只读接入检查

从本仓库运行 [check-access.mjs](../scripts/check-access.mjs)，占位符先替换：

```text
node scripts/check-access.mjs --project-root "<absolute-project-root>" --mcp-entry "<absolute-installed-chrome-devtools-mcp.js>" --main-url "http://127.0.0.1:<actual-main-port>" --browser-url "http://127.0.0.1:<actual-renderer-port>" --profile ui
```

检查现有 Node 范围、MCP entry／固定版本元数据、目录和声明端点；拒绝 credentials、远端 host、带 query／fragment 的 endpoint 或 main/renderer 相同地址。这里只接受明确回环 IP，不解析 `localhost`。`--profile diagnostic` 只改变打印的配置预览，不激活能力。

将预览的 command／args／env 填进对应宿主模板，保留模板中的宿主白名单和审批设置；不要把检查器的整份输出当宿主配置覆盖。

它不联网、不执行提供方、不扫描端口、不安装／启动应用、不写配置。只读取指定 entry 的祖先 package.json 元数据，不认证软件来源。`STATIC_CHECKS_PASS` 和退出码 0 **不证明任何 live 能力**；其他版本不匹配该基线，也不等于被判为不能使用。

该脚本仅为仓库开发辅助工具，不随 Skill 安装成为运行依赖；没有脚本也可按 references 完成相同静态核对和真实自检。

## 4. 必须实际确认的能力

1. 沿项目自己的启动入口取得所有权和端点事实；静态检查不证明 main/renderer 端口角色正确。
2. 官方 Node CLI 同一持久终端读取实际 main PID，取得查询结果再退出。无持续 stdin 不能写交互代理补能力。utility 另按 serviceName/PID 定位，激活须授权，不能盲接默认 9229。
3. 原生 MCP 选择正确页面，显式当前 pageId 和新 uid；多窗口先消歧，不能拿第一页或旧对象充数。
4. 只在业务写入已授权时做最小真实回归，分别记录工具、运行身份、实际结果及未运行项。

## 5. 权限能力与不能承诺的保护

| 可以配置的限制 | 不能替代的边界 |
| --- | --- |
| 1.15.0 禁用调用者 JS 求值入口，并关闭 DevTools UI 自动化 | 页面自身 JS、UI 触发逻辑和 Node CLI exec 不被一并禁用 |
| Codex MCP 工具白名单及审批；其他宿主使用自身实际权限机制 | 不限制整个终端或所有绕行途径；不能假设两种宿主策略等价 |
| 提供方 filesystem roots／workspace | 1.15.0 合并服务端与客户端 roots，并始终包含 OS temp；不是“仅项目”，也不隔离整个进程 |
| 宿主工具等待期限、必要输出／截图预算 | 不保证目标执行终止或目标输出字节受到硬限制 |
| 接入前检查回环 endpoint 与实例身份 | 不成为持续强制的网络隔离；后续配置可变化 |

强求值限制、凭据隔离或整个进程的文件／网络隔离必须由有效宿主／OS 环境承担。模板不改变这个安全契约；缺少必要保护时只标受影响任务，不通过文字降低要求。

## 6. 统一证据与离线报告

先按安装 Skill 的 [操作记录模板](../skill/electron-runtime-debug/references/evidence.md) 写一份已脱敏 JSON。用现有业务 ID／唯一输入关联不同来源，不按时间接近制造因果。

仓库可选 [summarize-evidence.mjs](../scripts/summarize-evidence.mjs) 合并多个操作记录：

```text
node scripts/summarize-evidence.mjs operation-a.json operation-b.json
node scripts/summarize-evidence.mjs --format markdown operation-a.json operation-b.json
```

只读取明确传入的 JSON，不读取其中 `nativeRef` 指向的日志或调用工具。保留输入顺序、来源、运行代次与原始引用；拒绝重复 ID、错目标／代次、未解析关联及仅凭时间的因果声明。额外字段不复制到输出；必要 summary／标识仍需调用者先脱敏。

输出分开标注 `structureValidation`、`verification: NOT_PERFORMED` 和 app／skill 的 `reportedCounts`。结构有效、报告合并成功、退出码 0 都不是运行时 PASS；独立核对实际原生记录和业务事实后另给验证结论。工具支持接入前无身份的 BLOCKED／NOT_RUN 声明，不要求捏造 PID/page。

## 7. 验证状态

固定版本模板的格式／参数及辅助脚本使用正反向测试检查。2026-12-06 已在专用 Codex／Windows 聊天实际注册 UI、diagnostic 及提供方拒绝对照：两组真实添加／搜索、诊断求值／reload、项目与临时目录截图、roots 外路径和 JavaScript URL 拒绝均取得独立证据。详细范围见 [权限配置真实验收](access-profile-validation.md)。

**人工审批没有验证成功**：实际会话为 `never`，配置保持 `prompt`，但没有出现人工审批，不能把配置存在当成强制确认。DevTools UI 旁路、同一 server 的热切换、Claude 及其他宿主未运行。本次不继承旧 20 项的其他能力，也不声明全局／进程沙箱。

2026-12-06 的本地工程验证：

- Codex 模板实际解析为 TOML，Claude Code 模板实际解析为 JSON；路径含空格时参数未被拆散。
- 白名单的 11 个工具名与当日保留的 MCP 1.15.0 实际 `tools/list` 一致。名称一致不证明新权限策略已生效。
- 包／全量单元测试 99 passed、0 failed、0 cancelled、0 skipped；32 份 JavaScript 语法检查、Skill 基础检查和 manifest 检查通过。
- 新脚本的 CLI 正反向执行使用隔离文件夹／数据；未执行提供方、连接端点、修改宿主配置或运行模型。

3.0.2 已在本地准备发布身份与说明；本地检查和既有 main CI 不代表该版本已在 OneTool 或 GitHub 发布。同版本源码修改不能冒充正式发布归档的原字节。版本、manifest、归档、真实新配置验收、平台扫描／发布状态及授权分别核验，不覆盖旧发布快照。
