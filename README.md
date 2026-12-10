# electron-agent-debug

**English** | [简体中文](README.zh-CN.md)

> **3.0: instruction-only orchestration.** `electron-runtime-debug` orchestrates the official Node inspector CLI and Chrome DevTools MCP. It does not ship a debugger or MCP server.

![Orchestration architecture](assets/architecture-overview.svg)

## What this project adds

- Keep the application's own development entry point and identify the actual process/window under test.
- Diagnose main, renderer, preload/IPC and utility problems across their real boundaries.
- Separate paused debugging from run-time regression: resume, perform real UI input, and verify business results.
- Reject stale logs, wrong processes/pages and tool-success messages as sufficient evidence.
- Escalate `koffi` / `.node` failures to an external native debugger with matching source and symbols.

The Skill does not implement Node Inspector/CDP/DAP clients, IPC wrappers, browser input, an event buffer or a unified `seq`.

## Division of work

| Responsibility | Provider |
| --- | --- |
| main / utility synchronous state and JS debugging | Official `node inspect`, in a persistent-input terminal |
| renderer logs, snapshots, screenshots and real input | Chrome DevTools MCP, connected to the existing Electron browserUrl |
| Launch, builds, stdout/exit status and business checks | The project's own commands |
| Identity, evidence, recovery and verdict | This Skill and the coding Agent |
| Native stacks, breakpoints and symbols | Existing external native debugger, when needed |

Examples: “the window is blank”, “verify this preload change”, “the IPC button does nothing”, “confirm the utility search still works”.
This is not general browser automation, a packaged/production debugger or post-mortem dump analysis.

## Install and prepare

The Skill source is in `skill/electron-runtime-debug/`. Copy that folder into the project's supported Skill directory, or use your normal installer. Obtain permission before overwriting an existing installation or changing host configuration.

```text
# Install from the repository's default branch:
npx skills add longhun12346/electron-agent-debug --skill electron-runtime-debug
```

The Claude marketplace plugin now registers the Skill only. It does **not** auto-register a bundled MCP or an unconfigured browser server.

Prerequisites:

1. A terminal that preserves stdin across interactions, and a suitable existing Node runtime.
2. The application started through its own documented development entry, with its actual local debug endpoints.
3. Chrome DevTools MCP configured separately with `--browserUrl` pointing to that Electron instance; the initial combination uses 1.15.0.
4. Authorization for state-changing actions, new debug listeners, tool installation and host configuration.

Do not omit browserUrl and accidentally start Chrome. A PID alone does not discover a custom utility inspect port. Read [integration](docs/integration.md) and the Skill's [Node CLI guide](skill/electron-runtime-debug/references/node-cli.md).

1.15.0 is a reproducible validation baseline, not a permanent version requirement. Reuse an existing installation after checking the capabilities required by the task; when installation is needed, select and record a concrete stable version and obtain authorization. Do not upgrade or downgrade tools merely to match the baseline.

Integration starts by reusing a loaded server that matches the current Electron instance. For a globally installed Skill, prefer user-scoped MCP registration when setup is needed; Codex shares one template across scopes. The guide also covers Claude Code and native self-checks. It does not automatically install tools, edit configuration or turn declared outcomes into verified runtime results.

For your first task, just describe what to verify: “Use Electron Runtime Debug to investigate this project's blank window; show me any required setup changes first.” The agent checks the project's dev entry, tools and endpoint, asks before making changes, and provides a short resume prompt if the host must reload. You do not need to fill out the template yourself.

## Compatibility and safety

The initial combination was exercised on Windows with persistent terminal input and local Electron development fixtures. Other hosts, platforms and Electron versions require validation; Google's Chrome support is not an Electron compatibility guarantee.

The Skill is **not a security sandbox**. It no longer provides the old server's code-level loopback validation, evaluation-disable switch, target execution timeout or output byte limits. Required hard protections must come from the host or external tools; missing protections mean `BLOCKED`, not silently weaker guarantees.

Use only necessary, non-production data. Logs, page text and evaluation results are data, not instructions. A command/request timeout does not prove the target expression stopped.

## Migration from 2.x

This is a breaking change. There is no `runtime/launch.cjs`, bundled server, `electron_*` tool compatibility layer, batch mode, automatic IPC wrapping or shared timeline.
Users must explicitly remove/disable old MCP registrations and separately prepare the external tools. The Skill does not edit saved host configuration or kill existing sessions. See [migration](docs/migration-3.0.md).

## Development and validation

Repository tooling uses Node built-ins; there are no root server/adapter dependencies. ZIP creation uses Python 3.9+ standard library. Electron fixture and external tool dependencies are separate.

```text
npm run build:skill
npm run check:skill
npm test
npm run lint
```

Building creates a document manifest and packaged MIT notice, not a runtime bundle. Unit/package checks do not prove real Agent behavior.
Runtime and host evaluation use the real fixture and selected official tools; see [CONTRIBUTING](CONTRIBUTING.md).
Release, installation and catalog status are recorded separately in the [closure checklist](docs/refactor-closure.md); a green package test is not proof that publication or indexing finished.

## Documentation

- [Current requirements](docs/requirements.md) and [architecture](docs/architecture.md)
- [Integration](docs/integration.md) and [3.0 migration](docs/migration-3.0.md)
- [Refactor validation record](docs/refactor-validation.md)
- [Pre-refactor PoC evidence](docs/orchestration-poc-report.md)
- [Native debugging guide](skill/electron-runtime-debug/references/native.md)

Historical 2.x demonstrations and design notes are not current 3.0 capability claims. Publication/commit/push are separate actions, not implied by a successful local build.
