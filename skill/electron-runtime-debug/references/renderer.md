# Chrome DevTools MCP：renderer

## 只连接实际 Electron

Chrome DevTools MCP 正式支持范围不等于 Electron 官方兼容保证。这里使用已验证的组合，连接项目当前 renderer browserUrl；不使用会另起 Chrome 的默认配置或自动选个人浏览器。

先 `list_pages`，按当前窗口的 title / URL 选择；重名或多个候选必须消歧，DevTools 页面不是业务窗口。BrowserWindow ID、webContents ID、CDP target ID 和 MCP `pageId` 不可互换。

本指南的工具形状来自 1.15.0；以宿主实际暴露的 schema 为准，不能给其他版本硬塞字段。工具名前缀由宿主决定，必须确认提供方是 Chrome DevTools MCP。

### 同名窗口、frame 与 webview

同名、同 URL 的两个窗口不能只靠标题绑定；使用项目可观察的窗口身份、业务上下文或经授权的定点标记消歧，再读 main 和 renderer 两侧。没有唯一依据就 BLOCKED，不默认第一个 page。补充案例用隔离实例的窗口标记证明选取，不承诺存在通用的 BrowserWindow ID → pageId 转换 API。

同源 iframe 的控件可出现在父页面快照中；已验证按父 pageId 和新 uid 真实输入/点击，再检查子 frame 结果。跨源 frame、不同嵌入方式和 Electron 版本仍须按场景验证，不能把 frame 编号当 pageId。

Chrome DevTools MCP 1.15.0 默认不把 `webview` 当普通 page。需要它时，先核对 main 的实际 guest webContents/type/URL；该版本显式选项 `--experimentalIncludeAllPages` 默认 false。经授权为所属工具会话启用后重新 `list_pages`，仍须验证 guest URL、身份和控件，不能把宿主页面的成功当 guest 成功。不自动改全局配置，也不把实验选项当稳定的全版本保证。

本次多目标案例中，guest 文本框的 `fill` 返回成功却仍为空；控制定位还发现文本写到了宿主新增框，单独通过 main 聚焦 guest 也没有解决。因此该组合先显式 `select_page` 选择当前 guest（需要显示时经授权 `bringToFront:true`），从新快照取 uid，真实 `click` 文本框后再 `type_text(text:<本次值>)`；不要先执行已知不兼容的 `fill` 再盲目补输入。返回宿主后同样显式选页并真实点击待输入字段，不只依赖之前的焦点。

原生宿主的逐步观察已证明这条 click/type_text 路线得到正确中文和按钮结果，宿主、同源 frame、另一窗口的输入及事件计数保持不变。切换 guest/宿主后仍须检查实际字段；guest 值正确不证明旁侧没有副作用。发现旁侧修改时先停止业务写入、保留证据并处理，不能只恢复字段后把旧尝试算通过，也不能用 JS 赋值补齐文字。本次最早的 frame 变化没有连续采样，不能倒推其具体原因；其他版本/嵌入方式需独立验收。

## 快照、输入和等待

1. `take_snapshot` 提供当前 `pageId`，读取对应元素的 uid。
2. `fill` / `click` / `press_key` 每次显式提供 pageId，使用当前快照的 uid；输入数据必须属于本次回归。
3. 之后等业务结果，不以“Successfully clicked”判定成功：
   - `wait_for` 提供有辨识度的 `text`，需要可见结果时设 `visible:true`。
   - `take_snapshot` / 小型只读 `evaluate_script` 核对最终状态。
   - 必要时 `take_screenshot` 保存视觉证据。
4. 操作与页面结果都必须来自本次运行；reload、窗口替换、崩溃或重连后重新 `list_pages` 与快照，不跨代复用 pageId/uid。

不要用 `evaluate_script` 中的 DOM `.click()`、`dispatchEvent`、直接赋 input.value 或调用业务桥接写 API 代替真实交互。它们可能绕过遮罩、disabled、输入事件和组件更新。

### 受控输入清空

本项目一次 Vue 搜索回归中，`fill(value:"")` 返回成功，但后续界面查询值回弹。清空非空字段时可用：

- 聚焦正确字段。
- Windows/Linux：`press_key` 的 `Control+A`，再 `Backspace`。
- macOS：按宿主实际键盘语义使用 `Meta+A`，再 `Backspace`；此平台组合须自行验证。
- 最后检查字段值与业务筛选结果，不只看 DOM 看起来空了。

这是已观察问题的可编排处理，不宣称所有输入组件都需要此顺序。非空 `fill`、中文和组件状态仍要核对；不得用 JS 赋值兜底冒充真实输入。

## 日志与证据边界

`list_console_messages` 明确设置 pageSize，先取必要的类型与数量；不要默认把所有日志送进上下文。记录操作前消息边界，操作后只解释新的相关消息。默认不要 includePreservedMessages；页面导航/重建后重建基线。

attach 之前的启动错误未必会补读。需要重现时，在授权范围内用项目的页面 reload/原启动入口，并确认错误来自此次重现；不能把空日志当健康，也不能为了补日志盲目反复重启。

main / utility 的日志边界与 renderer 消息编号不是同一序号。时间接近不证明一次 IPC 往返，结合请求/业务标记、源码与实际返回状态，见 [evidence.md](evidence.md)。

preload 隔离上下文不是页面世界。`window.<bridge>` 存在只证明页面看到了对象，不证明所有 preload/IPC 内部逻辑正确；不存在时结合 preload 路径、错误与导出源码定位。

不要假定 `webContents.getLastWebPreferences()` 一定包含构造时的 preload 路径；本次运行时没有该字段。路径应由项目源码/实际配置确认，再检查有效字符串和文件存在性，不能用 `existsSync(undefined)` 制造“文件不存在”的证据。

## 截图、窗口与对话框

- 文件输出需要宿主提供对应 MCP roots。根目录未授权时，按工具能力选择内联结果或报告限制，不放开任意目录，也不自写代理绕过。
- 截图超时先查 main 的 BrowserWindow：visible、minimized、bounds。需要恢复时针对正确窗口并在授权范围内调用 BrowserWindow 的 restore/show/focus，不在 webContents 上调用窗口方法。
- 不把截图等待新画面的原因套给快照/求值超时：另查当前目标是否暂停、被对话框阻塞或卡住，不能只因窗口隐藏就判定根因。外部工具可能有自己的等待机制，不继承旧 MCP 的无障碍树实现保证。
- JS dialog 与 Electron 原生文件/系统对话框不同。原生流程默认让用户操作并确认；不能用浏览器 dialog 工具假装覆盖原生对话框，也不要乱按键关闭未知窗口。
- 只有本次目标的当前阻塞状态能支持对话框归因；旧日志或旧连接留下的对话框记录不够。清空/裁剪日志不代表对话框已关闭，须重新观察或由用户确认正确窗口的实际状态。
- renderer 崩溃时，页面求值可能不可用。通过 main 针对正确 webContents 恢复，或使用项目已有恢复入口，再重新发现页面。

截图行为须按实际工具入口区分：早期 CLI 脚本探测中隐藏/最小化均超时，而本次原生宿主里隐藏截图超时、最小化截图成功，随后 main 仍确认处于最小化状态。两条路线恢复正确窗口后均有新截图和真实回归。不能把隐藏/最小化当作必然失败或所有截图超时的唯一根因，也不继承到其他平台。

JS alert 的真实点击响应可以包含当前 `Open dialog`；该组合在 alert 打开时 `list_pages` 超时，不能因 schema 标记“不被 dialog 阻塞”就保证调用不等待。已验证针对当前 pageId 的小范围 `list_console_messages` 仍提供当前 dialog 状态，再用 `handle_dialog(action:"accept")` 恢复；随后用新快照/真实业务检查证明已经放行。`console.clear()` 或裁剪旧输出没有关闭实际 alert。遇到不同结果时按现有证据处理，不循环调用页面枚举或重发业务写入。

网络、性能、内存等通用浏览器深度能力交给外部工具自己的文档，不在本 Skill 复制工具目录或承诺未验收的 Electron 支持。
