# 外部工具接入

本 Skill 不附带 MCP server、启动器、依赖安装器或批处理协议客户端。Node 侧使用已有 `node inspect`；renderer 侧由宿主另行配置 Chrome DevTools MCP。

## 首次接入：用户不用填配置模板

用户只需说要验证什么；项目不明确时补项目位置，原开发入口无法从项目查明时才问启动命令。不要让用户先找 Node 路径、MCP 入口或调试端口，也不把仓库检查脚本当作安装后的前置步骤。

1. **先判断是否要配置。** 只查 main／utility，或当前聊天已有匹配目标且够用的 renderer 服务，直接执行本次验证。若配置已保存但工具未加载，直接进入加载步骤，不重复安装或注册。
2. **缺接入时一次给齐方案。** 只读核对已知安装、项目开发入口和实际或拟用的回环端点。把确实需要的安装（版本、来源和目录）、注册（范围、端点与求值能力）、应用启动或调试端口变更列在同一个确认中，区分必做和可跳过项。仅对用户明确同意的各项执行，不默认安装、改项目或扩权；不能从本机确定的必要信息才提问。
3. **先保存并核对，再让宿主加载。** 确认配置只改预期条目。若当前聊天已经暴露所需工具，直接自检；若仍未加载，给出该宿主的一次明确动作（例如 Codex 桌面保存后的 **Restart**）。宿主还未启动时，用正常启动加载，不要求额外重启。
4. **重载后从断点继续。** 请求重载前，在回复里留下可直接粘贴的续接句，只包含项目、待验证行为、MCP 服务名与预期回环端点；不含凭据，也不沿用旧 PID／pageId。示例：`继续 Electron 验证：检查当前项目的保存按钮；使用已注册的 chrome-devtools（127.0.0.1:9222），先核对实例与页面，再只读取新快照。` 回到同一聊天说「继续」即可；换聊天时粘贴该句。重新核对工具、监听进程和页面，拿到原生自检结果才算接入成功，不要求用户重复提供已核实的信息。

## 先检查现有能力

- 只查 main／utility 时，不检查或配置 Chrome DevTools MCP。
- 需要 Node Inspector 时，核对 Node 与终端能否保持同一 CLI 会话并继续输入。仅做 renderer 截图且已确认目标时，不要求打开 main Inspector 或验证交互式 Node CLI。
- Chrome DevTools MCP 是否已在当前宿主可见，配置是否指向本次 Electron browserUrl。
- 实际 Node 要求、启动参数、工具 schema 与任务需要的权限能力是否已核对；初始组合验证使用的具体稳定版只是当时记录，不是固定基线，已有安装以实际版本核对为准。

已有版本经核对满足任务需要时直接复用，不因版本不同就重装或降级；版本更新也不自动证明兼容或更安全。所需持久终端或工具不可用时说明受影响的路线，不为“让它可用”自行写协议代理。

## 缺少接入时，先决定配置范围和目标

全局安装的 Skill 优先复用用户级 MCP；项目级 Skill、不能复用约定端口或需要独立权限的项目才用项目级注册。已有正确绑定的项目级 MCP 不必为了统一范围迁移。所有注册都可以共用本机同一份 MCP 包。

首次接入时，Agent 从当前 Node、已有相关 MCP 配置或已知工具目录核对 Node 路径和包内 `bin` 入口，从项目原开发命令核对调试参数与目标端点。给用户一份最小配置变更和明确的作用范围，不让用户重填本机可确定的路径；找不到的信息不猜。修改用户级配置前明确说明会影响其他聊天，并取得授权；不覆盖无关配置，不顺手迁移已有注册。

日常跨项目复用已约定的回环 renderer 端口，仍走各项目原开发入口；端口不变且当前工具可重新连接时，不改配置、不重载宿主。已有实例端口被占用时先核对归属，不抢端口、不停止其他实例。并行调试可注册多个具名服务，每个 `browserUrl` 固定绑定一个独立端点；服务名不是目标证明，`list_pages` 也只列该服务连接的实例。连接参数变更不依赖 `--watchConfig` 热切换。

每次切项目、重启或复用服务，先将配置端点、监听进程与本次获授权实例对应起来，再用该服务的 `list_pages` 核对目标页面，之后才做页面操作。目标不符或无法唯一确认时停止，不轮试不明服务、不按端口号或窗口标题猜归属。`pageId` 只在当前服务、当前连接代次内使用。

## 按阶段接入，不用安装成功代替可用

已有证据仍有效时复用，不为填表重装或重复注册；只推进当前缺失阶段。

| 阶段 | 必要证据 | 尚不能声称 |
| --- | --- | --- |
| 包已准备 | 已安装的具体版本、Node 要求与 bin 指向的 MCP entry | 宿主已加载该工具 |
| 配置已核对 | 对应宿主格式、实际 browserUrl、路径与本任务工具集 | 当前聊天工具已更新、权限已生效 |
| 当前聊天已加载 | 宿主实际暴露的提供方、工具名与 schema | 已连接正确 Electron 或业务通过 |
| 真实自检已完成 | 原生调用及结果、目标身份、当前页面/快照；需要 main 时取得 CLI 实际 PID | 未执行的业务、平台或其他调试场景通过 |

启动前把计划动作与当前聊天已加载的工具对照；足够就复用，不为了切换观察和交互反复改配置。确实缺少必要能力时，一次列出缺项和影响，经授权集中调整，再按宿主方式重载一次并核对实际工具列表。拿不到的观察单列，不用普通 CLI 冒充原生 MCP，也不把被拒绝或未返回结果的调用计为自检通过。

### 工具集由验收范围决定

- **纯截图**：页面选择、快照、截图；不要求求值或输入工具。
- **截图＋测量**：在纯截图所需能力之外，采集前核对测量需要的工具与授权。查 CSS 规则用 `get_css_styles`；它默认每页 10 条（`pageIdx`／`pageSize`），只读第一页不能断言“没有某规则/覆盖”；要读取实际 DOM 尺寸、位置或状态且没有其他原生测量入口时，先确认 `evaluate_script` 已加载且获准。不要为了截图关闭测量所需的工具类别。
- **真实交互回归**：还需实际 schema 中的点击、输入/按键及必要等待/对话框工具。配置只开放截图/查询时，不能声称交互回归已通过，也不能用求值写入补能力。
- **preload/IPC 诊断**：使用必要的小范围求值；只有需要验证改动生效时才走项目的 reload／重启入口。仍保留真实业务操作与两侧证据要求。

这是任务所需能力的检查，不是两套配置。工具名称和分组以实装版本与宿主为准；先核对所需工具，再申请必要增补，不自动开放整组工具。

## 版本选择、安装与配置授权

仅在本任务需要的工具缺失，或有证据表明现有版本不满足本任务，或用户要求更新时，才提出安装／升级方案：

1. **需要首次配置或安装时先查询当前稳定最新版。** 通过官方 npm 元数据查询当前稳定 `latest`（例如 `npm view chrome-devtools-mcp version` 或 `npm view chrome-devtools-mcp dist-tags.latest`），把结果作为候选；不凭记忆或旧文档固定版本号。
2. **核对候选版本再选型。** 读取候选版本自己的 `package.json`（`engines.node`、`bin`），用满足要求的实际 Node 运行入口 `--help`，核对参数、工具名／schema、权限和所需安全能力。`latest` 只用于查询候选，不能替代对候选版本本身的检查；需要时可查看该版本源码或发布记录中的 `docs/configuration.md` 与 `SECURITY.md`。
3. **说明并取得授权。** 说明选定的具体版本、来源、安装目录、执行第三方代码的风险，以及项目级／用户级影响；仅对用户明确同意的项执行。不默认全局安装、创建新端口、升级 Node 或替换已有工具。
4. **安装该具体版本并记录。** 按项目既有包管理方式，将**这次选定的具体版本**安装到用户指定的工具目录，并记录实际安装版本。不要把长期运行配置写成未经授权会自动更新的 `@latest`，也不要装进 Skill 目录。已有安装经核对满足任务需要时可直接复用；用户要求更新时再重新查询当前稳定最新版并重新核对，不自动更新。
5. **写配置前先查实际入口的帮助。** 从已核实的 `package.json` 的 `bin` 映射找到 `chrome-devtools-mcp` 入口（不是 `chrome-devtools` 普通 CLI），用满足版本要求的实际 Node 运行该入口的 `--help`，核对 `browserUrl`、布尔参数写法及任务所需的类别、求值和目录开关。不用 `npx` 隐式安装，不靠猜测反复改配置。帮助失败或必要参数不明确时，先核对安装、入口及对应版本文档；未确认的参数不要写入。帮助通过只证明参数可核对，配置后仍要验证工具可见性及目标身份。

Node 缺失或不满足所选版本的声明时，先说明所需调整及影响，再取得授权；不要为了套用模板示例自动升级／降级 Node。

Windows 若包管理器 `.ps1` 经 `pwsh -File` 转发后出现 registry/路径参数被拆分，先核对实际入口和必要 argv，不直接归因于包不可用或修改全局 registry。在已有安装授权范围内，可使用同一已安装包管理器的 Node CLI 入口，保留所选版本、安装目录与参数边界；不要换成未授权的安装器或环境。入口从本机实际安装核对，不硬编码个人路径。

先选择宿主和工具集；下面模板是**对应已核对版本的示例**，不是跨版本通用配置。占位符必须替换，不要原样注册。使用已安装的 MCP entry 与 Node 的绝对路径；启动配置不能在未授权时隐式下载工具。模板中的工具名、开关和 17 项白名单只是已核对版本的示例；实际参数、工具名和 Node 要求必须按所选安装版本的 `package.json`、`--help` 与 `tools/list` 核对。CI 锁定的 provider 版本仅是仓库回归夹具，不是用户安装基线；Node 要求以所选版本自己的声明为准，也不是 Electron 内嵌 Node 的要求。

其他版本需按对应文档／帮助和实际 schema 调整参数及白名单，不能盲目照抄本例。版本不同本身不是 BLOCKED；必要能力或保护无法确认时，只标受影响任务。

## Codex：日常开发模板（示例，按实际安装版本核对）

这 17 项覆盖选窗、界面证据、真实交互、定向诊断和 reload。适用于明确允许 renderer 求值的本地开发实例。获授权后将同一模板合并进 Codex 用户级配置（默认 `~/.codex/config.toml`）或受信任项目的 `.codex/config.toml`；不覆盖其他 server，不修改会话 `approval_policy`。示例按用户级复用编写，不固定某个项目的文件目录；需要额外文件 roots 时另按实际任务授权配置。并行时只复制该 server 区块，给两处表名使用同一新的唯一服务名，并指定另一个已确认端点。

模板服务名沿用 provider README 的 `chrome-devtools`（客户端配置键），它只是本地别名、不是目标身份证明；并行实例另取唯一服务名（可参考 `chrome-devtools-2`）；npm 包/入口仍是 `chrome-devtools-mcp`。

```toml
[mcp_servers.chrome-devtools]
command = "<absolute-node-executable>"
args = [
  "<absolute-installed-chrome-devtools-mcp.js>",
  "--browserUrl", "http://127.0.0.1:<actual-renderer-port>",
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
  "click", "fill", "type_text", "press_key", "wait_for", "handle_dialog",
  "evaluate_script", "get_css_styles", "list_network_requests",
  "navigate_page", "hover"
]

[mcp_servers.chrome-devtools.env]
CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS = "1"
```

白名单是已核对版本的示例工具名，不是跨版本通用 API；以实际安装版本 `--help` 和 `tools/list` 为准。新版本若新增 DevTools comments／`open_devtools` 等工具，按任务核对后再决定是否加入，不默认开放。已有 `tools.<tool>.approval_mode` 覆盖项需逐项核对，不能仅凭 `prompt` 假定每次都会询问。`evaluate_script` 能执行任意页面 JS，不是只读工具。若项目不允许页面求值，在同一模板中从 `enabled_tools` 移除 `evaluate_script`，并在 `args` 加上 `--no-javascript-evaluation`，不用维护另一份配置。若要求禁止所有目标求值，还需要宿主／OS 保护；这个开关不限制 Node CLI `exec`。

2026-12-06 的实际 Codex 验收会话为 `never`，没有出现人工审批；模板中的 `prompt` 不能作为本轮强制确认的证据。任务必须有人批准时，应在允许交互审批的宿主会话另验有效策略，不能由 Skill 自行改当前／全局审批来“跑绿”。

## Claude Code：用户级或项目级接入

全局安装优先复用用户级 MCP；需新注册时，经授权用 Claude Code 的 `claude mcp add --scope user`，按该版本帮助传入同一组 Node、入口、端点、参数和环境变量，不直接重写用户配置文件。项目级注册可用下面的 `.mcp.json`，由宿主确认／加载。审批沿用 Claude Code 实际规则，不能套用 Codex 的 TOML 字段。

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "type": "stdio",
      "command": "<absolute-node-executable>",
      "args": [
        "<absolute-installed-chrome-devtools-mcp.js>",
        "--browserUrl", "http://127.0.0.1:<actual-renderer-port>",
        "--workspace", "<absolute-project-root>",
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

此示例用于已授权 renderer 求值的本地开发项目。JSON 本身不实施上面的白名单；合并前按 Claude Code 实际权限机制核对工具范围和审批规则，不自动放行整组工具。项目禁止 renderer 求值时加上同一提供方禁用开关，不改项目策略来适配 Skill。

## DSH（DeepSeek Harness）：profile 配置模板

DSH 通过 profile 的 `cordis.patch.yml` 追加插件条目；本机路径示例为 `~/.dsh/profiles/desktop/cordis.patch.yml`，按实际 profile 核对（桌面端通常是 `desktop`）。修改 profile 或用户级配置前说明影响并取得授权，只增改预期条目，不覆盖其他插件或服务。

占位符必须替换，不要原样注册。使用已安装的 MCP entry 与 Node 的绝对路径，以及已验证的独立回环端点；模板关闭更新检查，不在启动时隐式下载工具：

```yaml
- insert:
    - id: mcp-server-chrome-devtools
      name: '@deepseek-ai/dsh-mcp-manager/server'
      config:
        serverName: chrome-devtools
        transport: stdio
        command: '<absolute-node-executable>'
        args:
          - '<absolute-installed-chrome-devtools-mcp.js>'
          - '--browserUrl'
          - 'http://127.0.0.1:<actual-renderer-port>'
          - '--no-experimental-devtools'
          - '--no-usage-statistics'
          - '--no-performance-crux'
        env:
          CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: '1'
        startupTimeoutMs: 90000
        toolCallTimeoutMs: 60000
        toolLoading: on-demand
```

服务名沿用 provider README 的 `chrome-devtools`，它是本地别名，不是目标身份证明；并行实例另取唯一 `serverName` 并绑定另一个已确认端点。模板不包含 Codex 式的逐工具白名单；DSH 实际加载的工具、权限和审批规则以当前宿主配置与当前聊天显示为准，不能套用其他宿主的策略。

`toolLoading: on-demand` 时，本机当前 DSH 版本观察到工具名为 `mcp__<serverName>__*`，需先按需加载（如调用 `load_tools`）再使用；保存 profile 后可观察到热加载，但仍以当前聊天的工具／资源列表为准，未出现时按宿主方式重载后复核，不假定所有 DSH 版本行为一致。工具可见后仍须按[最小真实自检](#最小真实自检)确认连接的是本次 Electron。

本会话在 DSH 宿主已完成 healthy 真实 Agent 场景；其他 DSH 场景尚未验证，不由此推广。

DSH 本身是 Electron 宿主时，启动目标 Electron 应用要按 [launch.md](launch.md) 检查当前启动命令的 `ELECTRON_RUN_AS_NODE`（只在本次启动环境中清除，不修改全局设置），避免应用按 Node 运行而不建窗口；此处不重复展开其他启动约定。

## 其他宿主：区分注册、工具发现和实际连接

1. 按该宿主实际支持的命令或界面注册和加载服务，不套用上面的配置格式。Codex 的 `enabled_tools` 是宿主侧逐工具白名单；提供方的 `--category-*` 是成组的开关，不是等价替代。分别核对两层的效果和权限，不能因为没有逐工具白名单就默认放行整组。
2. 注册返回成功后，在**当前聊天**用宿主的工具列表或发现机制查配置的服务及所需工具（例如有 `tool_search` 时，查服务名和 `list_pages`），确认真实工具名和 schema 可见。不假定统一前缀、搜索机制或热加载行为。
3. 没找到就说明「已注册／当前聊天未加载」，按宿主支持的方式重载后复核一次；仍不可见则将依赖该工具的项标 `BLOCKED`。不以自写 stdio／JSON-RPC 驱动或普通 CLI 证明当前聊天可调用。工具可见后，仍须按[最小真实自检](#最小真实自检)确认连接的是本次 Electron。

## 额外能力与权限边界

常用白名单不含批量表单、元素间拖放、文件上传、请求详情或性能录制。有明确任务时经授权集中增补，保留原端点、目录范围、版本和审批规则。`drag` 的元素间拖放与系统文件拖入不同；`upload_file` 只适用于相应的网页文件控件，不能验收系统原生文件对话框。请求详情可能包含 Cookie、请求头和正文，不为查看一个报错而常驻开启。

工具已加载不等于业务动作已获授权。`evaluate_script` 优先读必要的 DOM、状态或已许可的只读 IPC 结果，不用它代替真实交互，也不读凭据。UI 工具可改变数据，接受对话框、登录、发送、卸载或其他业务写入仍要符合本次授权；白名单**不是只读模式或安全沙箱**。

已核对版本的有效文件 roots 是服务端指定目录与客户端提供目录的**并集，并始终包含 OS 临时目录**。`--workspace` 不是“只能访问该项目”，不能缩小客户端已给出的其他目录，也不隔离 Electron 的全部文件访问。实测项目外临时目录截图成功、其他 roots 外指定目录被提供方拒绝。需要仅项目范围时必须另有有效隔离，不能把此选项当成等价保护。以上是该版本的实现与实测，不推广为所有版本的契约；实际安装版本需另核对其目录和权限机制。

60 秒限制宿主等待，不保证目标操作取消。2026-12-06 验证的是当时的 UI／诊断组合与提供方拒绝对照，不等于当前 17 项白名单已整体验收；人工审批、DevTools UI 旁路、同一 server 热切换及其他宿主也不在该次通过范围。

## 最小真实自检

按本次任务涉及的通道记录项目启动入口、授权范围、实际端点、已知 owner PID 与工具版本。沿项目自己的入口启动，不由模板代启动应用。

1. 需要 main 时，用同一真实持久终端 `node inspect <actual-main-host>:<actual-main-port>`；单独发 `exec('process.pid')`，取得实际返回值和新 prompt，核对授权实例，再退出自己的 CLI。严格禁止求值的任务不能执行这一步，应说明缺口。
2. 需要 renderer 时，先核对服务与目标监听进程，再用原生 MCP `list_pages` 根据窗口／项目 URL／角色标记选页，显式 pageId 取得新快照。多窗口歧义未解开不能默认第一页。
3. 如任务授权业务写入，用当前 uid 执行项目自己的最小回归动作，并核对真实结果；未授权时只做观察，不能声称业务回归通过。
4. 分开报告：接入阶段、CLI 真实身份、MCP 当前页面、已执行的视觉/业务回归。恢复暂停、结束自己的 CLI；应用及配置按所有权与保留约定收尾，详见 [evidence.md](evidence.md)。

不能持续 stdin、工具不可见、页面歧义或必要权限缺失时，只标受影响自检项，不安装代理补能力。指定工具链验收不改用其他截图/浏览器工具填补通过结果；获准的替代路线另报。只读配置检查器无法证明这四步已完成。

不同宿主的配置格式、工具名前缀和重载方式不同，不把上面的示例套用到其他宿主。新工具未进入当前会话时须按宿主方式重载；改完配置不等于已经可调用。

文件输出还需要对应 MCP roots；宿主权限不是 Skill 自己能扩大的。telemetry/CrUX/更新检查的关闭以实际版本确认，不能宣称工具完全离线。

## 3.x 迁移与回退

Skill 名称仍是 `electron-runtime-debug`，但新包不再提供旧 `electron_*` 工具和 `runtime/launch.cjs`。迁移不能只替换说明后继续调用原服务：

1. **保存旧安装和配置**。切换前备份完整旧 Skill 目录及其 MCP 注册配置，保留旧副本直到新路径自检通过；不先覆盖旧包或删除旧入口。
2. **先检查新前提**。按任务准备：Node Inspector 路线确认终端能持续输入、Node 适用；renderer 路线核对或经授权准备指向实际 Electron 的独立 Chrome DevTools MCP。需要原代码级硬保护时，先确认宿主／外部工具承担；缺失则只阻断受影响路线，不默认降低要求。
3. **准备好后再切换**。经授权安装新 Skill、停用旧 MCP 注册并加载新配置；不同时调用新旧工具，不自动修改宿主配置或停止旧会话及其他实例。
4. **执行上面的最小真实自检**。按任务取得所用通道的身份与实际结果；只有写入已授权时才做业务回归。安装成功、工具可见或静态检查通过不是兼容性通过。

新前提未满足时先保留旧安装和注册。切换后需要回退时，恢复本次暂停、结束自己的新调试会话，再经授权恢复完整旧 Skill 与配套 MCP 配置，并按宿主方式重新加载。仅恢复旧注册、却让它指向新包，不能恢复已移除的 runtime；工具回退也不自动撤销业务数据变更。

旧事件序号、批处理、IPC 包装与服务环境变量不迁移成假兼容层，不因旧环境变量仍存在就认为保护仍有效。

上游：[Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp)（按所选版本查看其 `docs/configuration.md` 与 `SECURITY.md`）、[Codex MCP](https://developers.openai.com/codex/mcp/)、[Claude Code MCP](https://code.claude.com/docs/en/mcp)、[Node debugger](https://nodejs.org/api/debugger.html)。DSH profile 的配置结构以本机实际 profile 与宿主配置为准；本 Skill 不复制全部上游用法。
