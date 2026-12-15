# 3.0 案例与验证层

| 目录 | 用途 |
| --- | --- |
| [vue-vite-app](vue-vite-app/README.md) | 真实开发入口、故障/恢复夹具，脚本通过官方 Node/Chrome CLI 验证实际行为 |
| [host-e2e](host-e2e/README.md) | 真实 Agent 使用 Skill 与原生终端/MCP；不能用脚本化参考解法代替 |
| [external-e2e](external-e2e/README.md) | 对调用者已启动的外部项目做工具接入/身份检查，不判业务 PASS |
| [native-eval](native-eval/README.md) | 原生问题、源码/符号与外部调试器的独立评估材料 |

夹具的端口、运行代次和数据是本次创建的，不扫描/替换用户应用。故障开关不是 Skill 的配置。
没有旧 MCP 客户端、批处理或统一 seq；测试专用 CLI 驱动调用官方 CLI 并仅读取 `/json/list` 就绪元数据，不实现 Inspector/CDP/WebSocket 调试协议，不随 Skill 发布，也不得作为 Agent 缺少持久终端时的隐藏后门。

包/单元、官方工具真实回归、真实 Agent、外部项目与 native 结果分别报告；历史通过不能继承给新组合。
