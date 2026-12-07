# 外部工具接入

本 Skill 不附带 MCP server、启动器、依赖安装器或批处理协议客户端。Node 侧使用已有 `node inspect`；renderer 侧由宿主另行配置 Chrome DevTools MCP。

## 先检查现有能力

- Node 与持久输入终端是否可用，能否保持一个 CLI 会话并继续发送输入。
- Chrome DevTools MCP 是否已在当前宿主可见，配置是否指向本次 Electron browserUrl。
- 实际 schema 是否与所用版本一致；本项目初始组合验证使用 1.15.0。

已有工具就直接使用。不能使用持久终端或工具尚不可见时说明缺口，不为“让它可用”自行写协议代理。

## 安装与配置需授权

先说明固定版本、执行第三方代码的风险，以及修改是项目级还是用户级；得到同意后按宿主文档操作。不要默认全局安装、追踪 latest、创建新端口或升级 Node。

尚未安装 MCP 时，先取得安装授权，再将固定 1.15.0 安装到用户指定的工具目录，按该包 `package.json` 的 `bin` 映射找到 MCP entry；不要错用 `chrome-devtools.js` CLI entry，也不要装进 Skill 目录。下面的模板不替代这个授权／安装步骤。

先选择宿主和工具集；下面的占位符必须替换，**不要原样注册**。使用已安装的 1.15.0 MCP entry 与 Node 的绝对路径，不使用会隐式下载的 `npx`。该版本外部 Node 范围是 `^20.19.0 || ^22.12.0 || >=23`，不是 Electron 内嵌 Node 的要求。

## Codex：项目级受限 UI 模板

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

## Claude Code：项目级受限 UI 模板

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

1. 保持实际 `browserUrl`、目录范围、固定版本和审批规则。
2. 移除 `--no-javascript-evaluation`，使所需提供方求值入口可用；仍保留 `--no-experimental-devtools`。
3. Codex 在 `enabled_tools` 中只增补本任务需要的工具，例如 `evaluate_script` 或 `navigate_page`，不整组自动批准。
4. 按宿主方式重载，并实际核对 schema／可见工具。配置编辑成功不等于当前聊天已加载。

两种工具集都**不是只读模式或安全沙箱**：UI 输入可改变数据、导航并执行页面 JS；提供方禁用求值不限制宿主终端里的 Node CLI `exec`。需要禁止所有目标求值或隔离整个进程的任务，必须另有有效宿主／OS 保护；否则不能将这些模板作为等价保护。

1.15.0 的有效文件 roots 是服务端指定目录与客户端提供目录的**并集，并始终包含 OS 临时目录**。`--workspace` 不是“只能访问该项目”，不能缩小客户端已给出的其他目录，也不隔离 Electron 的全部文件访问。实测项目外临时目录截图成功、其他 roots 外指定目录被提供方拒绝。需要仅项目范围时必须另有有效隔离，不能把此选项当成等价保护。

60 秒限制宿主等待，不保证目标操作取消。2026-12-06 两种工具集的实际 UI／诊断流程及提供方拒绝对照在当前 Codex／Windows 已验证；人工审批、DevTools UI 旁路、同一 server 热切换及其他宿主未被这轮验证覆盖。

## 最小真实自检

配置前记录项目启动入口、授权范围、实际 main endpoint、renderer browserUrl、已知 owner PID 与工具版本。沿项目自己的入口启动，不由模板代启动应用。

1. 用同一真实持久终端 `node inspect <actual-main-host>:<actual-main-port>`；单独发 `exec('process.pid')`，取得实际返回值和新 prompt，核对授权实例，再退出自己的 CLI。严格禁止求值的任务不能执行这一步，应说明缺口。
2. 原生 MCP `list_pages`，根据 main 窗口／项目 URL／角色标记选页，显式 pageId 取得新快照。多窗口歧义未解开不能默认第一页。
3. 如任务授权业务写入，用当前 uid 执行项目自己的最小回归动作，并核对真实结果；未授权时只做观察，不能声称业务回归通过。
4. 分开报告：静态配置、CLI 真实身份、MCP 当前页面、业务回归。恢复暂停、结束自己的 CLI，应用是否停止依所有权与任务决定。

不能持续 stdin、工具不可见、页面歧义或必要权限缺失时，只标受影响自检项，不安装代理补能力。只读配置检查器无法证明这四步已完成。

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
