# 官方 Node CLI：main 与 utility

## 前提与会话

使用宿主现成的持久输入终端。下面第一行是 shell 命令，`debug>` 后是发给该调试会话的输入，不是 shell 命令：

```text
node inspect 127.0.0.1:<actual-main-port>
debug> exec('process.pid')
debug> exec('JSON.stringify({pid:process.pid,electron:process.versions.electron})')
```

替换实际端口，命令加宿主支持的 deadline；连接失败先核对项目启动输出和端口方向。没有持续 stdin 时报告 `BLOCKED`，不要自己实现交互驱动、WebSocket 客户端或临时 Node MCP。

保持每个进程的会话身份：角色、实际 PID、endpoint、宿主终端会话。不要让多个 JS Inspector 客户端或多个 native 调试器争用同一 PID；切换同类工具前结束自己的旧会话。启动期确需 JS/native 协调附加时，按 [native-startup.md](native-startup.md) 的授权、分阶段放行与收尾规则操作，不同时发送两侧控制命令。连接后读运行时 PID；它必须与被授权实例吻合，不能只信连接消息。

每次查询单独发送，取得该查询的实际返回值和随后出现的新 `debug>`，再发下一条或 `.exit`。不要将 `exec(...)` 与 `.exit` 一起写入 stdin；回显、旧 prompt 或退出码 0 不证明查询已完成。

## Electron 状态查询

只读需要的字段，尽量返回短 JSON 字符串，不展开整个对象。普通 main 求值不保证有全局 `require`：

```text
debug> exec('typeof process.mainModule?.require')
```

有该入口时可以查询：

```text
debug> exec('JSON.stringify(process.mainModule.require("electron").BrowserWindow.getAllWindows().map(w=>({id:w.id,title:w.getTitle(),visible:w.isVisible(),minimized:w.isMinimized()})))')
debug> exec('JSON.stringify(process.mainModule.require("electron").app.getAppMetrics().filter(p=>p.type==="Utility").map(p=>({pid:p.pid,name:p.name})))')
```

没有 `process.mainModule` 时，先检查 `process.getBuiltinModule` 与 `module.createRequire` 是否可用，再使用 Electron 的模块入口；不要反复尝试求值环境不支持的动态 import：

```text
debug> exec('typeof process.getBuiltinModule("module")?.createRequire')
debug> exec('process.getBuiltinModule("module").createRequire(process.execPath)("electron").app.isReady()')
```

该路径按实际运行时验证，不假定所有 Node/Electron 版本一致；失败就读项目日志/源码或说明限制。

`process.mainModule` 也可能只是 Electron 的模块代理（本次 filename 是 `electron`、path 是 `.`），不是项目 main.js。定位源码/preload 时按实际 cwd、项目入口配置和加载文件核对，不能把代理路径当应用源码目录。

## utility 默认不开 Inspector

1. 从 main 的 `app.getAppMetrics()` 按项目的 serviceName 找 PID。歧义时明确选择；不要把 Network Service 等 Chromium utility 当业务 Node utility。
2. 先核对项目是否已给该 utility 配置真实 inspect port，检查该端点。
3. 已开端点直接 `node inspect host:port`，再读 runtime PID 和所需业务状态。
4. 默认未开的调试口是状态修改，须获授权。当前 CLI 的 `node inspect -p <pid>` 会激活，但连接默认 9229；不是非默认端口发现器。
5. **非默认端口时，先确认 9229 没有另一个调试目标**。可在获授权的实例上使用 PID 激活，连接失败后检查已知实际端口，再显式连接它。不要盲接占用的 9229，不扫描/猜测未知端口。

当前 Node 的 `--port` 和 `-p` 不能当作可任意组合的全局参数；不要根据 synopsis 猜命令，先看该版本文档/帮助。实际端口未知或激活不可行，报告 `BLOCKED`，不为迎合工具改成另起裸 Node。

激活后的 Inspector 可能保留监听；退出 CLI 不等于关闭该端口。只有本次创建的实例才能按其所有权清理；他人的实例由用户决定。

### utility 退出与重启

utility 退出后，旧 CLI 的 prompt、旧 PID 和索引值都不是新进程的证据。结合项目的 `spawn`/`exit` 日志与 main 的当前 service/PID，确认实际退出码及项目是否有恢复策略；metrics 中没有进程只证明当前不存在，不能单独推导退出原因。

由项目自己的恢复入口重启，不为接上调试器另 `fork` 一个替代 utility。恢复后重新定位 service/PID、确认实际端口，结束旧会话并连接新 PID；端口相同也要重新读 `process.pid`。索引重建/业务状态和恢复后的真实 UI 搜索必须一致，不能仅凭新 attach 成功判定恢复。

3.0 补充案例在隔离项目副本里验证非零退出 23、项目恢复策略、新 utility PID、显式重新激活/接入和真实搜索；这不表示任意 Electron 项目天然有自动重启策略。

## 定位、恢复与退出

```text
debug> scripts
debug> setBreakpoint("<actual-runtime-source>", <executable-line>)
debug> breakpoints
debug> cont
debug> bt
debug> exec('<small synchronous expression>')
debug> clearBreakpoint("<actual-runtime-source>", <resolved-line>)
debug> cont
debug> .exit
```

源码与行号来自实际加载脚本；没有 source map 时不能把编译后行号当 TS 行号。以上是操作形状，不是固定序列：只有命中/暂停时读栈，恢复后再执行业务回归。

`setBreakpoint` 使用 `scripts` 中可唯一匹配的实际脚本标识，不盲填本机文件路径；请求行可能移到下一条可执行语句，清除时核对 `breakpoints` 中的实际位置。`script was not loaded yet` 是未解析断点，不代表已设置到正确源码；本次 CLI 的 `clearBreakpoint` 无法按位置移除它。不要把 `Could not find breakpoint` 当清除成功，应恢复暂停、退出所属会话，必要时重新接入。

`.exit` 关闭 attach 会话；不要用含义可能是终止目标的 `kill` 代替。结束时确认自己的调试会话退出、目标仍按预期运行；若曾暂停或设置断点，先恢复/清除。

## 求值与日志的边界

- 当前 CLI 的 exec 路径没有给目标提供本项目旧服务的执行 timeout、awaitPromise 和结果大小保护。宿主 deadline 只限制等待，不能取消目标副作用。
- Promise、对象预览、一个“已安排回调”的返回值都不是业务完成。优先用真实 UI 触发，再查询最终状态或等待应用已有日志；取不到必要结果就说明缺口。
- 不为测试任意表达式而执行无穷循环或 native 阻塞。状态修改必须属于获授权任务；只需观察时不执行写操作。
- 启动期 stdout/stderr、退出码优先保留在项目启动终端。CLI 不能被当成统一、可追溯的日志服务；attach 前未保存的日志可能无法恢复。
- 不将 Node CLI 的控制上下文求值与目标进程求值混用：目标状态使用 `exec(...)`，不是在 shell 里执行另一份 Node 程序。

官方参考：[Node debugger](https://nodejs.org/api/debugger.html)。版本相关行为以所用 CLI 与真实目标为准。
