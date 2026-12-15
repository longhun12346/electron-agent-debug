# Chrome DevTools MCP：renderer

## 只连接实际 Electron

Chrome DevTools MCP 正式支持范围不等于 Electron 官方兼容保证。这里使用已验证的组合，连接项目当前 renderer browserUrl；不使用会另起 Chrome 的默认配置或自动选个人浏览器。

先 `list_pages`，按当前窗口的 title / URL 选择；重名或多个候选必须消歧，DevTools 页面不是业务窗口。BrowserWindow ID、webContents ID、CDP target ID 和 MCP `pageId` 不可互换。

本指南的工具形状与参数示例来自已核对版本的实测；以实际安装版本的 `--help`、`tools/list` 和宿主实际暴露的 schema 为准，不能给其他版本硬塞字段。工具名前缀由宿主决定，必须确认提供方是 Chrome DevTools MCP。

### 同名窗口、frame 与 webview

同名、同 URL 的两个窗口不能只靠标题绑定；使用项目可观察的窗口身份、业务上下文或经授权的定点标记消歧，再读 main 和 renderer 两侧。没有唯一依据就 BLOCKED，不默认第一个 page。补充案例用隔离实例的窗口标记证明选取，不承诺存在通用的 BrowserWindow ID → pageId 转换 API。

同源 iframe 的控件可出现在父页面快照中；已验证按父 pageId 和新 uid 真实输入/点击，再检查子 frame 结果。跨源 frame、不同嵌入方式和 Electron 版本仍须按场景验证，不能把 frame 编号当 pageId。

Chrome DevTools MCP 默认不把 `webview` 当普通 page，已核对版本的显式选项 `--experimentalIncludeAllPages` 默认 false；实际默认行为与参数以安装版本的 `--help` 和 schema 为准。需要它时，先核对 main 的实际 guest webContents/type/URL；经授权为所属工具会话启用后重新 `list_pages`，仍须验证 guest URL、身份和控件，不能把宿主页面的成功当 guest 成功。不自动改全局配置，也不把实验选项当稳定的全版本保证。

本次多目标案例中，guest 文本框的 `fill` 返回成功却仍为空；控制定位还发现文本写到了宿主新增框，单独通过 main 聚焦 guest 也没有解决。因此该组合先显式 `select_page` 选择当前 guest（需要显示时经授权 `bringToFront:true`），从新快照取 uid，真实 `click` 文本框后再 `type_text(text:<本次值>)`；不要先执行已知不兼容的 `fill` 再盲目补输入。返回宿主后同样显式选页并真实点击待输入字段，不只依赖之前的焦点。

原生宿主的逐步观察已证明这条 click/type_text 路线得到正确中文和按钮结果，宿主、同源 frame、另一窗口的输入及事件计数保持不变。切换 guest/宿主后仍须检查实际字段；guest 值正确不证明旁侧没有副作用。发现旁侧修改时先停止业务写入、保留证据并处理，不能只恢复字段后把旧尝试算通过，也不能用 JS 赋值补齐文字。本次最早的 frame 变化没有连续采样，不能倒推其具体原因；其他版本/嵌入方式需独立验收。

## 快照、输入和等待

1. `take_snapshot` 提供当前 `pageId`，读取对应元素的 uid。
2. `fill` / `click` 每次显式提供 pageId，并使用当前快照的 uid；`press_key` 只需 `key` 和 pageId，不需要 uid；输入数据必须属于本次回归。参数以宿主实际 schema 为准。
3. 之后等业务结果，不以“Successfully clicked”判定成功：
   - `wait_for` 的 `text` 是必填的字符串数组，放入有辨识度的文本；需要可见结果时设 `visible:true`。
   - `take_snapshot` / 小型只读 `evaluate_script` 核对最终状态。
   - 必要时 `take_screenshot` 保存视觉证据。
4. 操作与页面结果都必须来自本次运行；reload、窗口替换、崩溃或重连后重新 `list_pages` 与快照，不跨代复用 pageId/uid。

`wait_for` 超时不证明文案不存在，也不能仅凭提示归因于中文、大小写或空白。先核对当前页面和 frame、新快照里的无障碍名、实际 DOM 文本及可见性条件；必要时使用有辨识度的短文本，或经授权做定向只读 DOM 查询。节点存在、匹配文本与画面确实可见是不同证据；视觉判断还要核对实际画面。

不要用 `evaluate_script` 中的 DOM `.click()`、`dispatchEvent`、直接赋 input.value 或调用业务桥接写 API 代替真实交互。它们可能绕过遮罩、disabled、输入事件和组件更新。

悬停菜单、提示或悬停态样式用当前快照的 `uid` 调 `hover`，随后核对实际可见内容或状态；不要直接触发事件。追 CSS 原因时用 `get_css_styles` 读取该元素生效和被覆盖的规则；它默认每页 10 条（`pageIdx`／`pageSize`），只看第一页不能断言“没有某规则”或“没有覆盖”，需要时翻页或调整 `pageSize`，配合截图或定向尺寸测量，不把规则存在当成布局通过；参数以实际 schema 为准。

### 实现后对照设计稿

用用户提供的参考图（如 Figma Frame 导出图），或用宿主已配置且有权限的设计工具获取。拿不到设计图时，可以提供应用截图，但不判定设计一致。先核对窗口内容尺寸、主题、语言、页面状态与截图比例，等字体和图片稳定后给实际 Electron 页面截图；并列两份来源，报告差异、已检查范围与未覆盖项。只有需要量化或定位差异时才用相应测量工具；截图范围、容差与结论见 [evidence.md](evidence.md)。

### 纯视觉观察与临时展示 fixture

截图/设计对照不必执行有副作用的登录、卸载等流程。先保留当前自然状态的截图；所需分支不自然出现时，可在已授权的运行时求值范围内临时展示真实组件。改展示状态是目标写入，不因叫 fixture 就成为只读操作。

1. 读组件及相关状态来源，确认修改只影响展示；有登录、计数、持久化或 IPC 副作用时，不能套用纯展示 fixture。没有可逆展示入口时报告该分支未覆盖，申请合适测试数据或项目既有测试入口，不伪造业务成功。
2. 保存原始属性/ref/descriptor 与必要窗口状态，唯一绑定当前组件。写入前确认该值是渲染实际依赖、可逆且能触发更新的状态；不要改普通常量或只改不驱动渲染的实例属性。只临时切换已确认的文案、可见性或展示分支，不改登录态、持久 locale/提示计数，不调用业务写 API，不用临时 CSS 覆盖、替换 DOM 或另一份模板做出期望截图。获授权的产品源码修复与 HMR 生效另行记录。
3. 等组件更新和所需图片/字体就绪后，用原生 MCP 截图与定向测量。标明自然状态或 fixture、实际 OS、展示分支、语言、尺寸单位、DPR 与容差；Windows 上展示 macOS 模板不等于 macOS 实机验收。
4. 在正常、错误或超时返回后的收尾中恢复并核对原状态，优先用 `try/finally`；等待超时不保证目标代码已停止。HMR/reload 已替换组件时，旧引用失效不能算恢复成功，应重新观察新实例并说明恢复缺口；不要把旧 descriptor 写进新实例。
5. 视觉 `PASS` 只针对已测布局与资源，不证明真实登录/卸载或触发逻辑。修复复验使用相同期望值/容差，尽量以修复前已知错误验证断言会拒绝旧结果；没有像素差统计时不宣称逐像素一致。

无需为普通截图创建 fixture；只有任务需要、自然状态无法覆盖且展示改写获授权时使用。它不是自有 MCP/协议客户端，也不是通用业务 mock。结果与恢复记录按 [evidence.md](evidence.md) 单列范围。

### 瞬时缺陷与冷启动首帧

`take_screenshot` 只证明截图时刻。对**已打开页面**的瞬时变化，所选版本和宿主已暴露并获准时，可用上游 `screencast_start`／`screencast_stop`：先绑定页面，在触发前开始录制，触发后停止，只保留授权范围内的片段。录屏开始成功不证明帧率足以捕获该现象。

**冷启动首次可见帧**不等于 attach 后第一帧；上述工具需要已有 `pageId`，且只录 renderer，不能证明覆盖原生窗口边缘。确需首帧或原生窗口取证时，优先使用能在触发前等待、且能覆盖所需画面的项目现有或宿主录制工具，经授权后单列工具、录制范围、触发与实际覆盖起点、可见缺帧和限制。不自建 CDP／stdio 客户端填补能力；没有覆盖到必要时段就报告未覆盖，补充证据不能回填指定 MCP 路线通过。按 [evidence.md](evidence.md) 限定结论。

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

怀疑白屏或交互失败来自文档、脚本、样式或接口加载时，对正确页面用 `list_network_requests`，按 `resourceTypes` 和 `pageSize` 缩小范围，默认不混入旧导航请求。核对本次操作与相关请求的方法、状态或失败结果；不要输出含会话信息的完整 URL，也不为取状态读取请求头或正文。没有请求不等于没有 IPC，也不覆盖 main／utility 发起的网络请求。

需要验证 preload 或页面改动生效且 HMR 不足时，可在授权范围内对当前页面用 `navigate_page(type:"reload")`，先确认不会丢失用户未保存状态；`navigate_page` 的 `handleBeforeUnload` 默认 `"accept"`，页面可能有未保存状态时应显式传 `"dismiss"` 或先确认/保存，避免直接丢弃；不传 `initScript` 或换成任意 URL。参数以实际 schema 为准。随后重新发现页面和快照、重建日志边界，再做真实回归。应用内导航仍用实际控件，不用 `navigate_page` 代替。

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

深度网络分析、性能录制和内存诊断按需查外部工具文档，不作为本 Skill 的日常接入前提，也不承诺未验收的 Electron 支持。
