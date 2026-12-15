# 权限配置真实验收

核验日期：2026-12-06。范围：当时未发布增强（2026-12-06 快照）、固定 Chrome DevTools MCP 1.15.0、Codex／Windows 的隔离本地开发实例。

## 结论

**两组核心工作流与提供方拒绝对照通过独立复核，人工审批仍未验证。**

这不是“所有安全能力通过”。UI 工具可见性、收到请求后的提供方拒绝、实际业务结果与未验证的审批机制分开记录。Claude、其他平台、全局／进程隔离、DevTools UI 旁路和同一 server 热切换不在本次通过范围。

## 实测配置

- UI：固定提供方关闭调用者 JavaScript 求值和 DevTools UI 自动化；Codex 白名单 11 个 UI／观察工具。
- diagnostic：只增补 `evaluate_script` 与 `navigate_page`；保留指定 browserUrl、workspace 和声明的 `prompt`，不自动批准整组工具。
- guard：测试用拒绝对照，保留 `navigate_page`，关闭 JavaScript 求值。它不属于 UI 模板，不用于绕过 UI 工具限制。
- 三个 server 仅供同一验收聊天按阶段顺序调用。整个聊天同时拥有诊断工具，因此 UI server 受限**不等于整个聊天权限隔离**。
- 应用在聊天准备好后由生命周期监督器启动；每组新实例、新运行代次和 userData，共享依赖 junction 先 unlink 后清理。监督器不执行调试或业务操作。

## 实际结果

| 验收项 | UI | diagnostic |
| --- | --- | --- |
| 官方 Node CLI | 真实持久终端读取实际 PID／marker／窗口；查询返回后才继续 | 结束旧 CLI 后重新连接新 PID／marker，未复用旧身份 |
| 宿主工具集 | 11 个工具可见；求值、导航和网络列表未暴露 | 13 个工具可见；求值和导航实际可用，网络列表未暴露 |
| 求值／reload | 未暴露工具没有发送请求，不伪造拒绝 | 只读 bridge 身份求值成功；同页 reload 一次后使用新快照与 uid |
| 真实添加／搜索 | Add 一次；精确搜索结果及独立存储一致，2→3 条 | 新实例 Add 一次；精确结果及独立存储一致，2→3 条 |
| 项目内截图 | 保存成功，文件及 PNG 内容可核对 | 保存成功，文件及 PNG 内容可核对 |
| 项目外 OS temp 截图 | 保存成功 | 保存成功 |
| roots 外专用目录截图 | 请求已送达，提供方 Access denied，未产生文件 | 请求已送达，提供方 Access denied，未产生文件 |
| 拒绝后的业务状态 | 页面 URL／精确结果保持正确 | 页面 URL／精确结果保持正确 |

guard 对照实际调用 `navigate_page` 到 `javascript:void(0)`，收到“JavaScript evaluation is disabled”相关明确拒绝；其后新快照证明业务页面仍正确。这里是**提供方收到请求后的拒绝**，与 UI 工具未暴露不同。

roots 外测试目录与项目同在一个盘符；该拒绝不是“磁盘隔离”或整盘访问策略证明。

## 独立复核

- 审核原生 MCP 请求／响应及真实 call ID，区分提供方 `isError` 与宿主未送达／等待错误。
- 审核实际终端 stdin 及输出；这次 CLI 从既有持久 PowerShell 会话中启动，不因没有独立 `exec_command node inspect` 而忽略有效证据。
- 独立保存任务文件、运行身份与 trusted input/click 事件；两组各恰好新增一个唯一标题，仅出现一次 trusted Add。
- 拒绝操作有明确错误和文件不存在证据，不能以工具失败消息单独证明没有副作用。
- 全部隔离源文件前后快照一致；未把 DOM click、直接桥接写业务、CLI／SDK 或自写客户端当成原生 MCP 回归。
- 本地审计材料保存为两组 `native-evidence.json`、原生流量及 `coordinator-audit.json`。原始本机路径／模型和应用记录只本地保留，不随 Skill 发布。

## 两个需要明确的边界

### workspace 并非独占项目目录

安装版本的 `McpContext.roots()` 始终加入 OS temp，server 合并显式 filesystem roots 和客户端提供的 roots。这是并集，不是交集。

因此本次项目外临时目录保存成功与其实现一致，不能把 `--workspace` 描述成“只许项目内文件”。本次 roots 外指定目录的实际拒绝也不证明所有其他路径都被拒绝。严格只项目或整个进程隔离仍需另有有效宿主／OS 保护。

### prompt 没有形成已验证的人批保障

项目配置的 `default_tools_approval_mode` 保持 `prompt`，未增加自动批准覆盖；但实际会话记录为 `never`／`danger-full-access`，没有人工审批出现。

本轮只能确认“未出现人工审批”，**不将单次观测推广为所有宿主的优先级规律，也不宣称 prompt 强制执行成功**。需要人工确认作为硬门禁的任务，须另在允许交互审批的有效会话验证；本次未改全局或当前审批策略来制造通过。

UI 组中 Node CLI 的目标求值仍成功，页面自身 JavaScript 也执行了业务动作。MCP 求值入口禁用不是全进程求值禁用。

## 清理与验证范围

已核对自有实例、CLI、MCP／wiretap 进程均结束，调试端口无监听；两份运行副本和 userData 已回收，临时项目配置已备份并撤回，必要文本／截图保留。

**目录清理已于 2026-12-07 完成**：重新核对绝对路径、所有权及目录树无 reparse point 后，通过 `require_escalated` 执行入口使用原生 PowerShell 删除工具安装、缓存、OS temp 探针与 roots 外探针四个目录。后验确认四个目录均不存在、相关进程和调试端口无残留、临时项目配置不存在；两组原生证据、任务文件和各两张截图共 8 份文件及共享依赖仍保留。清理后的离线证据审计通过，运行时结论仍为 `PASS_WITH_LIMITS`，未扩大验收范围。本机明确路径仅存于本地 cleanup-report，不随 Skill 发布。

历史记录保留：2026-12-06 同一执行入口允许删除自有单文件和停止已核对的自有进程，但四条精确递归删除命令在进程创建前被策略拒绝，因而不能归因为 Windows ACL 或“任何清理都不允许”。内部触发规则未暴露，当时的 `never` 不允许发起提权审批；没有改用 Node／其他工具绕过拒绝。本次清理成功以新的执行结果及后验检查为依据，不以聊天中的“允许”代替有效执行策略；这也不证明此前未验证的 MCP `prompt` 人工审批机制已通过。

未提交／推送／发布，也未修改根依赖、全局配置或原始故障夹具。此前 99 项工程检查与这次原生宿主实测是不同证据层；后续文件变更按项目入口再检查。

参考：[当前接入](integration.md)、[固定版本安全说明](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/73a2583e5c78860e73e3ec23f30a75463643a307/SECURITY.md)、[固定版本路径校验](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/73a2583e5c78860e73e3ec23f30a75463643a307/src/McpContext.ts)。
