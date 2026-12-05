# 外部工具接入

本 Skill 不附带 MCP server、启动器、依赖安装器或批处理协议客户端。Node 侧使用已有 `node inspect`；renderer 侧由宿主另行配置 Chrome DevTools MCP。

## 先检查现有能力

- Node 与持久输入终端是否可用，能否保持一个 CLI 会话并继续发送输入。
- Chrome DevTools MCP 是否已在当前宿主可见，配置是否指向本次 Electron browserUrl。
- 实际 schema 是否与所用版本一致；本项目初始组合验证使用 1.15.0。

已有工具就直接使用。不能使用持久终端或工具尚不可见时说明缺口，不为“让它可用”自行写协议代理。

## 安装与配置需授权

先说明固定版本、执行第三方代码的风险，以及修改是项目级还是用户级；得到同意后按宿主文档操作。不要默认全局安装、追踪 latest、创建新端口或升级 Node。

下面是配置形状，端口必须替换成项目实际值；不是可直接执行的命令，也不授予修改配置权限：

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": [
        "chrome-devtools-mcp@1.15.0",
        "--browserUrl", "http://127.0.0.1:<actual-renderer-port>",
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

`npx` 可能下载包，必须已经获安装授权；使用预先安装的可执行文件时按其真实路径配置。不要省略 browserUrl，否则可能启动另一份 Chrome。

不同宿主的配置格式、工具名前缀和重载方式不同；上面的 JSON 是示例，不给所有宿主通用命令。新工具未进入当前会话时请用户按宿主方式重载，不谎称已经可调用。

文件输出还需要对应 MCP roots；宿主权限不是 Skill 自己能扩大的。telemetry/CrUX/更新检查的关闭以实际版本确认，不能宣称工具完全离线。

## 3.0 迁移

- Skill 名称仍是 `electron-runtime-debug`，但不再提供旧 `electron_*` 工具和 `runtime/launch.cjs`。
- 旧 MCP 注册指向已移除入口，需用户明确移除/停用；本 Skill 不自动改宿主配置或停止旧会话。
- 旧事件序号、批处理、IPC 包装与服务环境变量不迁移成假兼容层。
- 原代码级保护不再由本项目实现。需要硬限制时先确认宿主/外部工具是否承担，缺失则 BLOCKED；不默认降低安全要求。
- 更新 Skill 后先在项目真实入口上验证 Node CLI、renderer 对象与业务回归，不把安装成功当兼容性通过。

上游：[Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp)、[Node debugger](https://nodejs.org/api/debugger.html)。本 Skill 只编排 Electron 专属流程，不复制全部上游工具用法。
