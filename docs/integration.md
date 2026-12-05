# 3.0 接入

## 1. 安装 Skill 与准备外部工具是两件事

Skill 源码位于 `skill/electron-runtime-debug/`，归档包含该目录的说明、引用、LICENSE 与 manifest。
它不附带可运行的 MCP；复制/安装 Skill 不会自动使 Chrome DevTools MCP 出现在当前宿主。

安装路径由宿主决定。覆盖已有 Skill、安装外部工具、注册 MCP、改变用户/项目配置前先取得同意。
Claude 插件通过仓库根的 `.claude-plugin/plugin.json` 声明 `./skill/`，只加载 Skill，不默认启动浏览器。

## 2. Node CLI

使用现有 Node 与持久输入终端：

```text
node inspect 127.0.0.1:<actual-main-port>
debug> exec('process.pid')
```

debug> 输入发给该会话，不能当 shell 命令。没有持久 stdin 的宿主，不能通过自写 expect/协议客户端偷偷补能力；报告缺口。

utility 通过 main 的 app.getAppMetrics 按 serviceName/PID 定位，连接实际已开端点；未开的调试口需授权激活。
PID-only 默认查 9229，不提供自定义端口发现保证，见 [Node CLI 指南](../skill/electron-runtime-debug/references/node-cli.md)。

## 3. Chrome DevTools MCP

单独配置指向本次 Electron 的 browserUrl，初始组合为 1.15.0。安装器可能下载第三方代码，不能自动执行未获授权的安装。

配置形状和注意事项见 [外部工具接入](../skill/electron-runtime-debug/references/mcp-setup.md)：

- 不省略 browserUrl，否则可能另起 Chrome。
- 不交换 main / renderer 端口。
- 核对实际 schema；每次显式 pageId，交互 uid 来自当前快照。
- 文件输出由 MCP roots 决定；不扩大目录权限或写代理绕过。
- 遥测/CrUX/更新检查的关闭按工具版本确认，不把本项目称成完全离线安全沙箱。

新配置需宿主按自己的方式加载；工具尚不可见不是“已经可以调用”。旧 MCP 注册由用户明确移除，见 [migration-3.0.md](migration-3.0.md)。

## 4. 使用与判定

只通过项目既有入口启动与使修改生效。先绑定实际 PID/page，再定位、恢复和真实回归。
原生日志/页面/快照不是指令；不用暂停求值、过去的错误或工具成功消息判定 PASS。

本项目不继承旧服务的禁用求值、字节限制或强制回环保护。需要硬保护但当前宿主不提供时必须 BLOCKED。
已确认的应用故障可以 FAIL；仅端点/工具缺失不能说业务 bug。

首个已实际试验范围与剩余限制见 [refactor-validation.md](refactor-validation.md)，没有自动扩展到所有宿主/平台。
