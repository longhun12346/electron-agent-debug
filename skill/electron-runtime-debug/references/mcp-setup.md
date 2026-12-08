# 外部工具接入

本 Skill 不附带 MCP server、启动器、依赖安装器或批处理协议客户端。Node 侧使用已有 `node inspect`；renderer 侧由宿主另行配置 Chrome DevTools MCP。

## 先检查现有能力

- Node 与持久输入终端是否可用，能否保持一个 CLI 会话并继续发送输入。
- Chrome DevTools MCP 是否已在当前宿主可见，配置是否指向本次 Electron browserUrl。
- 实际 Node 要求、启动参数、工具 schema 与任务需要的权限能力是否已核对；本项目初始组合验证使用 1.15.0，**这是验收基线，不是强制安装版本**。

已有版本经核对满足任务需要时直接复用，不因它不是 1.15.0 就重装或降级；版本更新也不自动证明兼容或更安全。不能使用持久终端或工具尚不可见时说明缺口，不为“让它可用”自行写协议代理。

## 按阶段接入，不用安装成功代替可用

已有证据仍有效时复用，不为填表重装或重复注册；只推进当前缺失阶段。

| 阶段 | 必要证据 | 尚不能声称 |
| --- | --- | --- |
| 包已准备 | 已安装的具体版本、Node 要求与 bin 指向的 MCP entry | 宿主已加载该工具 |
| 配置已核对 | 对应宿主格式、实际 browserUrl、路径与本任务工具集 | 当前聊天工具已更新、权限已生效 |
| 当前聊天已加载 | 宿主实际暴露的提供方、工具名与 schema | 已连接正确 Electron 或业务通过 |
| 真实自检已完成 | 原生调用及结果、目标身份、当前页面/快照；需要 main 时取得 CLI 实际 PID | 未执行的业务、平台或其他调试场景通过 |

工具仍不可见时，说明缺失阶段并按宿主方式重载；需要用户操作时请求一次明确动作，返回后核对实际工具列表。不用反复改配置、重装包或调用普通 CLI 来替代“已加载”。被拒绝或未返回结果的原生调用不计为自检通过。

### 工具集由验收范围决定

- **截图/视觉观察**：页面选择、快照、截图；定向 DOM 测量需要求值工具及对应授权。只有观察任务时，没有 click/fill 不构成缺口。
- **真实交互回归**：还需实际 schema 中的点击、输入/按键及必要等待/对话框工具。配置只开放截图/查询时，不能声称交互回归已通过，也不能用求值写入补能力。
- **preload/IPC 诊断**：按任务增补小范围求值/reload，仍保留真实业务操作与两侧证据要求。

这里列的是能力，不是跨版本通用工具名；先核对所选版本和宿主白名单，再申请必要增补，不自动开放整组工具。

## 版本选择、安装与配置授权

仅在本任务需要的工具缺失，或有证据表明现有版本不满足本任务时，才提出安装／升级方案：

1. 读取官方发布信息／npm 元数据，选择当时适用的具体稳定版本，核对其 Node 要求、参数、工具与安全能力。`latest` 可用于查询候选，不能替代对候选版本的检查。
2. 说明选定版本、来源、安装目录、执行第三方代码的风险，以及项目级／用户级影响，取得对应授权。不默认全局安装、创建新端口、升级 Node 或替换已有工具。
3. 按项目既有包管理方式，将**这次选定的具体版本**安装到用户指定的工具目录，并记录实际安装版本。不要把长期运行配置写成未经授权会自动更新的 `@latest`，也不要装进 Skill 目录。
4. 从该版本 `package.json` 的 `bin` 映射找到 MCP entry，区分 MCP 与普通 CLI；不能永久依赖旧版本的文件名。按所选版本配置后，实际核对工具可见性、对象身份和最小自检结果。

Node 缺失或不满足所选版本的声明时，先说明所需调整及影响，再取得授权；不要为了套用 1.15.0 的示例自动升级／降级 Node。

Windows 若包管理器 `.ps1` 经 `pwsh -File` 转发后出现 registry/路径参数被拆分，先核对实际入口和必要 argv，不直接归因于包不可用或修改全局 registry。在已有安装授权范围内，可使用同一已安装包管理器的 Node CLI 入口，保留所选版本、安装目录与参数边界；不要换成未授权的安装器或环境。入口从本机实际安装核对，不硬编码个人路径。

先选择宿主和工具集；下面是 **1.15.0 验收基线的示例**，不是跨版本通用配置。占位符必须替换，不要原样注册。使用已安装的 MCP entry 与 Node 的绝对路径；启动配置不能在未授权时隐式下载工具。1.15.0 的外部 Node 范围为 `^20.19.0 || ^22.12.0 || >=23`，其他版本读取自己的声明；两者都不是 Electron 内嵌 Node 的要求。

其他版本需按对应文档／帮助和实际 schema 调整参数及白名单，不能盲目照抄本例。版本不同本身不是 BLOCKED；必要能力或保护无法确认时，只标受影响任务。

## Codex：项目级受限 UI 模板（1.15.0 基线）

在获授权后合并进项目 `.codex/config.toml`，不覆盖已有其他 server，不修改全局配置或会话 `approval_policy`。项目应已被宿主信任；管理员要求和现有覆盖项可能改变最终效果。

```toml
[mcp_servers.chrome_devtools]
command = "<absolute-node-executable>"
args = [
  "<absolute-installed-chrome-devtools-mcp.js>",
  "--browserUrl", "http://127.0.0.1:<actual-renderer-port>",
  "--workspace", "<absolute-project-root>",
  "--no-javascript-evaluation",
  "--no-experimental-devtools",
  "--no-usage-statistics",
  "--no-performance-crux"
]
startup_timeout_sec = 90
tool_timeout_sec = 60
default_tools_approval_mode = "prompt"
enabled_tools = [
  "list_pages", "select_page", "take_snapshot", "take_screenshot",
  "list_console_messages", "get_console_message",
  "fill_form", "click", "press_key", "type_text", "handle_dialog"
]

[mcp_servers.chrome_devtools.env]
CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS = "1"
```

白名单是 1.15.0 的工具名；不是所有版本通用 API。已有 `tools.<tool>.approval_mode` 覆盖项需逐项核对，不能仅凭 `prompt` 假定每次都会询问。未列出的导航／内存／求值等工具按实际任务和授权增补。

2026-12-06 的实际 Codex 验收会话为 `never`，没有出现人工审批；模板中的 `prompt` 不能作为本轮强制确认的证据。任务必须有人批准时，应在允许交互审批的宿主会话另验有效策略，不能由 Skill 自行改当前／全局审批来“跑绿”。

## Claude Code：项目级受限 UI 模板（1.15.0 基线）

在获授权后合并进项目 `.mcp.json`，由 Claude Code 确认／加载项目 MCP。不要写入全局 `~/.claude.json`；审批沿用该宿主实际权限规则，不能套用 Codex 的 TOML 字段。

```json
{
  "mcpServers": {
    "chrome_devtools": {
      "type": "stdio",
      "command": "<absolute-node-executable>",
      "args": [
        "<absolute-installed-chrome-devtools-mcp.js>",
        "--browserUrl", "http://127.0.0.1:<actual-renderer-port>",
        "--workspace", "<absolute-project-root>",
        "--no-javascript-evaluation",
        "--no-experimental-devtools",
        "--no-usage-statistics",
        "--no-performance-crux"
      ],
      "env": {
        "CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS": "1"
      }
    }
  }
}
```

该模板只使用提供方的求值禁用／目录限制；**没有冒充 Codex 的工具白名单或逐工具审批**。更细的工具授权在 Claude Code 自身的权限设置里核对，不自动增加整组工具放行。

## 授权运行时诊断工具集

需要 renderer 的小范围求值、preload/IPC 观察或 reload 时，先说明能力变化并取得授权：

1. 保持实际 `browserUrl`、目录范围、所用的具体版本和审批规则，不顺带升级工具。
2. 核对该版本的求值开关后再调整。1.15.0 基线移除 `--no-javascript-evaluation` 以开放所需求值入口，仍保留 `--no-experimental-devtools`；其他版本按实际参数保持相同的授权边界，不盲目复制开关。
3. Codex 在 `enabled_tools` 中只增补本任务需要的工具，例如 `evaluate_script` 或 `navigate_page`，不整组自动批准。
4. 按宿主方式重载，并实际核对 schema／可见工具。配置编辑成功不等于当前聊天已加载。

两种工具集都**不是只读模式或安全沙箱**：UI 输入可改变数据、导航并执行页面 JS；提供方禁用求值不限制宿主终端里的 Node CLI `exec`。需要禁止所有目标求值或隔离整个进程的任务，必须另有有效宿主／OS 保护；否则不能将这些模板作为等价保护。

1.15.0 的有效文件 roots 是服务端指定目录与客户端提供目录的**并集，并始终包含 OS 临时目录**。`--workspace` 不是“只能访问该项目”，不能缩小客户端已给出的其他目录，也不隔离 Electron 的全部文件访问。实测项目外临时目录截图成功、其他 roots 外指定目录被提供方拒绝。需要仅项目范围时必须另有有效隔离，不能把此选项当成等价保护。以上是该基线的实现与实测，不推广为所有版本的契约；其他版本需另核对其目录和权限机制。

60 秒限制宿主等待，不保证目标操作取消。2026-12-06 两种工具集的实际 UI／诊断流程及提供方拒绝对照在当前 Codex／Windows 已验证；人工审批、DevTools UI 旁路、同一 server 热切换及其他宿主未被这轮验证覆盖。

## 最小真实自检

配置前记录项目启动入口、授权范围、实际 main endpoint、renderer browserUrl、已知 owner PID 与工具版本。沿项目自己的入口启动，不由模板代启动应用。

1. 用同一真实持久终端 `node inspect <actual-main-host>:<actual-main-port>`；单独发 `exec('process.pid')`，取得实际返回值和新 prompt，核对授权实例，再退出自己的 CLI。严格禁止求值的任务不能执行这一步，应说明缺口。
2. 原生 MCP `list_pages`，根据 main 窗口／项目 URL／角色标记选页，显式 pageId 取得新快照。多窗口歧义未解开不能默认第一页。
3. 如任务授权业务写入，用当前 uid 执行项目自己的最小回归动作，并核对真实结果；未授权时只做观察，不能声称业务回归通过。
4. 分开报告：接入阶段、CLI 真实身份、MCP 当前页面、已执行的视觉/业务回归。恢复暂停、结束自己的 CLI；应用及配置按所有权与保留约定收尾，详见 [evidence.md](evidence.md)。

不能持续 stdin、工具不可见、页面歧义或必要权限缺失时，只标受影响自检项，不安装代理补能力。指定工具链验收不改用其他截图/浏览器工具填补通过结果；获准的替代路线另报。只读配置检查器无法证明这四步已完成。

不同宿主的配置格式、工具名前缀和重载方式不同；上面的 JSON 是示例，不给所有宿主通用命令。新工具未进入当前会话时请用户按宿主方式重载，不谎称已经可调用。

文件输出还需要对应 MCP roots；宿主权限不是 Skill 自己能扩大的。telemetry/CrUX/更新检查的关闭以实际版本确认，不能宣称工具完全离线。

## 3.x 迁移与回退

Skill 名称仍是 `electron-runtime-debug`，但新包不再提供旧 `electron_*` 工具和 `runtime/launch.cjs`。迁移不能只替换说明后继续调用原服务：

1. **保存旧安装和配置**。切换前备份完整旧 Skill 目录及其 MCP 注册配置，保留旧副本直到新路径自检通过；不先覆盖旧包或删除旧入口。
2. **先检查新前提**。确认终端能持续输入、Node 适用，并经授权准备指向实际 Electron 的独立 Chrome DevTools MCP。需要原代码级硬保护时，先确认宿主／外部工具承担；缺失则只阻断受影响路线，不默认降低要求。
3. **准备好后再切换**。经授权安装新 Skill、停用旧 MCP 注册并加载新配置；不同时调用新旧工具，不自动修改宿主配置或停止旧会话及其他实例。
4. **执行上面的最小真实自检**。取得 Node CLI 的实际身份结果和当前 renderer 页面，按任务需要核对 utility；只有写入已授权时才做业务回归。安装成功、工具可见或静态检查通过不是兼容性通过。

新前提未满足时先保留旧安装和注册。切换后需要回退时，恢复本次暂停、结束自己的新调试会话，再经授权恢复完整旧 Skill 与配套 MCP 配置，并按宿主方式重新加载。仅恢复旧注册、却让它指向新包，不能恢复已移除的 runtime；工具回退也不自动撤销业务数据变更。

旧事件序号、批处理、IPC 包装与服务环境变量不迁移成假兼容层，不因旧环境变量仍存在就认为保护仍有效。

上游：[Chrome DevTools MCP 1.15.0 配置](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/73a2583e5c78860e73e3ec23f30a75463643a307/docs/configuration.md)、[安全边界](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/73a2583e5c78860e73e3ec23f30a75463643a307/SECURITY.md)、[Codex 配置](https://developers.openai.com/codex/config-reference)、[Claude Code 项目 MCP](https://code.claude.com/docs/en/mcp-quickstart)、[Node debugger](https://nodejs.org/api/debugger.html)。2026-12-06 核对固定版本来源；本 Skill 不复制全部上游用法。
