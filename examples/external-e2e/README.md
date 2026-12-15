# 外部开发应用：接入与身份检查

3.0 不再下载/构建外部项目或启动本仓库 MCP。调用者用项目自己的入口准备已授权的本地开发 Electron，再提供实际 main / browser 端点与页面标题。

```powershell
$env:ELECTRON_E2E_MAIN_URL = 'http://127.0.0.1:<actual-main-port>'
$env:ELECTRON_E2E_CDP_URL = 'http://127.0.0.1:<actual-browser-port>'
$env:ELECTRON_E2E_PAGE_TITLE = '<actual-window-title>'
$env:CHROME_DEVTOOLS_CLI_ENTRY = '<approved-chrome-devtools-mcp-install-dir>/out/Default/gen/src/bin/chrome-devtools.js'
npm run test:e2e:external
```

本脚本仅附加官方 Node CLI 与 Chrome CLI，核对 runtime PID、main 窗口与 renderer 的 title/URL、实际快照。
它不会停止用户应用、另起 Chrome、重构外部代码或宣称业务 PASS。

`CONNECTIVITY_VERIFIED` 只表示所选工具与对象的接入/身份检查；业务、故障、原生和真实 Agent 验收另行执行。
工具安装与调试连接需已有授权；应用不得带真实生产凭据。缺少明确端点/标题直接报前提缺失，不猜测。
