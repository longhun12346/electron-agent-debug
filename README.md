# electron-agent-debug

**English** | [简体中文](README.zh-CN.md)

> Attach-only runtime diagnostics for Electron apps, as a lightweight MCP server (10 tools) plus an [Agent Skill](https://agentskills.io). Read main, renderer, and utility process logs on **one unified `seq` timeline**, evaluate code, take screenshots and accessibility snapshots, click and type in the real window — and when a native call (`koffi`, `.node`) misbehaves, trace straight from JS into WinDbg/cdb, gdb, or lldb. Node.js 20+, zero install step for the runtime.

![electron-agent-debug architecture](assets/architecture-overview.svg)

### Live Demo (Real Electron App)

Attached to `examples/vue-vite-app` with `instrument: ["ipc"]` → typed `"Verify IPC timeline"` via `electron_type` → clicked **Add** via `electron_click` → waited for Main-process IPC log via `electron_wait_for` → navigated to **Activity** and captured screenshots:

![Live demo walkthrough on vue-vite-app](assets/demo-walkthrough.gif)

## Scope at a Glance

`electron-agent-debug` is an **Electron cross-process runtime evidence layer for coding agents**. It is most useful when a symptom in the renderer may actually be caused by the main process, preload, IPC, or a utility process.

| Area | This project provides | Use another project or workflow for |
| --- | --- | --- |
| Best fit | Main-process failures, preload/contextBridge issues, IPC flows, utility-process diagnostics, renderer crashes, and runtime evidence after a code change | Pure type/build errors or general browser testing |
| Lifecycle | Attach to an Electron app that the agent has already started, using agent-provided loopback endpoints | Choosing project commands, allocating ports, starting, stopping, or restarting the app |
| MCP vs Skill | MCP provides endpoint connections, target selection, bounded logs, evaluation, snapshots, screenshots, minimal interaction, and structured errors. The Skill provides diagnostic order and evidence rules | Treating a successful tool call as proof that the product behavior is correct |
| Renderer tooling | A focused set of renderer capabilities needed to connect UI actions with main-process evidence | Full browser automation, network mocking, tracing, performance profiling, or broad browser compatibility testing |
| Companion tools | Works alongside Playwright MCP or Chrome DevTools MCP when deeper renderer, network, or performance analysis is needed | Replacing those tools for their primary browser-automation use cases |
| Data and security | Loopback-only endpoints, bounded in-memory events, bounded evaluation results, and controlled screenshot output | Production diagnostics, remote endpoints, authentication, multi-tenant isolation, or automatic redaction |

The MCP server assumes one agent session and one application. It does not make the final business judgment. The agent combines runtime evidence with the project's own regression checks and reports `PASS`, `FAIL`, or `BLOCKED`.

The Skill does not provide a general desktop automation framework. Dragging, hovering, keyboard shortcuts, network recording, profiling, heap snapshots, JavaScript source breakpoints, and native dialog or menu mocks are outside the current contract. Native debugging beyond the JavaScript boundary uses an external debugger and requires matching source and symbols.

The detailed contracts live in [Requirements](docs/requirements.md), [Architecture](docs/architecture.md), and the [Agent Skill](skill/electron-runtime-debug/SKILL.md). The platform and data-handling limits are summarized again in [Boundaries & Platform Support](#boundaries--platform-support).

## Why This Exists

Existing approaches for letting coding agents debug Electron apps fall into two extremes:

- **Renderer-only browser MCPs** (e.g., `chrome-devtools-mcp`, Playwright): blind to the Main process (Node Inspector) and utility processes — they cannot diagnose window creation failures, preload/contextBridge issues, or bidirectional IPC. Splitting main and renderer into two separate MCPs breaks timeline alignment.
- **All-in-one Electron debuggers**: expose 50–100+ tools and try to own app startup/shutdown, bloating model context and breaking on complex dev toolchains (`electron-vite`, Forge, monorepos).

**`electron-agent-debug` takes a focused middle ground:**

1. **Tri-Channel + Unified `seq` Timeline**: Main Inspector, Renderer CDP, and optional Utility Process share one monotonic event sequence. One `electron_click` returns an `afterSeq` that filters both Main IPC logs and Renderer errors simultaneously.
2. **Attach-Only, Zero Lifecycle Magic**: Your agent starts the app using your project's own command (`pnpm dev`, `electron-vite`, etc.). The MCP stays project-agnostic, ships with 3 runtime dependencies, and runs via Node.js 20+ with no build step.
3. **JS-to-Native Debugging Loop**: When a `koffi` or `.node` native function returns the wrong result, the Skill captures JS-side evidence first, then guides an external debugger (WinDbg/cdb on Windows, gdb/lldb on Linux and macOS) with user consent to set source breakpoints, inspect raw bytes/variables, patch, rebuild, and re-verify.
4. **Structured Evidence, Not Guesswork**: Bounded, structured runtime facts from MCP + an explicit evidence matrix in the Skill so the agent reports `PASS`, `FAIL`, or `BLOCKED` backed by real execution.

## MCP Tools (10 Total)

| Category | Tools | Purpose |
| --- | --- | --- |
| Connect | `electron_attach`, `electron_targets` | Attach to main / renderer / utility channels; pick windows (DevTools auto-excluded) |
| Observe | `electron_status`, `electron_logs`, `electron_wait_for` | Inspect channel/dialog status, read unified `seq`-indexed logs, wait for log or expression signals |
| Inspect | `electron_evaluate`, `electron_screenshot`, `electron_dom_snapshot` | Evaluate JS in target scope, capture PNG screenshots, dump accessibility tree with `[ref=…]` |
| Interact | `electron_click`, `electron_type` | Click or type in the real window by accessibility `[ref=…]` or `role` + `name` |

- `electron_evaluate` and expression-based `electron_wait_for` are enabled by default; set `ELECTRON_DEBUG_ALLOW_EVAL=0` in the host MCP `env` to disable evaluation, interaction, utility attach, and instrumentation.
- Screenshots are written to `ELECTRON_DEBUG_OUTPUT_DIR` (defaults to OS temp dir, keeps latest 50).
- To inspect a **utility process**, pass `utility` (`serviceName` or `pid`) to `electron_attach` while the main channel is online and eval is allowed (uses `process._debugProcess`; pass `--inspect-port=<free-port>` in `execArgv` if port 9229 is busy).

## Common Scenarios & Native Case Study

- Verify main-process startup, `BrowserWindow` creation, crashes, and exit reasons.
- Debug `preload`, `contextBridge`, and IPC end-to-end (pass `instrument: ["ipc"]` to trace `IPC invoke <channel>` on the shared timeline).
- Diagnose blank windows, frontend runtime errors, and actual rendered UI via screenshots + accessibility snapshots.
- Trace misbehaving native modules (`koffi`, `.node`) from JS into C/C++/Rust source breakpoints — see [native.md](skill/electron-runtime-debug/references/native.md) and the full walkthrough in [Case Study: From JS Call to C++ Breakpoint](docs/case-study-native-debugging.md).

### Quick Example: Catching a Bug Inside a `koffi` Native Function

A native function `sum_sizes` (recursive directory size) returned `30` instead of `100` (verified end-to-end on Windows):

1. Reproduced via `electron_evaluate` (main scope) → confirmed `30` and captured main `pid` + `afterSeq`.
2. With user consent, attached `mcp-windbg` (`cdb`) to the main process and set 3 source-line breakpoints in the loop.
3. Triggered the call: recursion hit once instead of three times and stopped on a stray `break;` that exited after the first subdirectory.
4. Removed `break;`, stopped the app before rebuilding (avoiding `LNK1168`), restarted, re-attached, and verified `100`.

## Installation & Setup

The Skill is named **`electron-runtime-debug`** (formerly `electron-debug`). The repository and MCP server remain `electron-agent-debug`.

The Skill package bundles the built MCP server (`runtime/server.cjs`), integrity launcher (`runtime/launch.cjs`), manifest, and licenses. **Only Node.js 20+ is required** — no `npm install` or build step.

### Option 1: Agent Skills CLI (Recommended)

```bash
# Project-level
npx skills add longhun12346/electron-agent-debug --skill electron-runtime-debug

# Global (shared across projects)
npx skills add longhun12346/electron-agent-debug --skill electron-runtime-debug --global
```

Installing the Skill does not auto-register the MCP server. Your agent verifies integrity via `node <skill-dir>/runtime/launch.cjs --verify` and asks your consent before registering MCP. Until reload (or without MCP registration), it can run one-shot batches via `launch.cjs --run` (see [MCP Setup](skill/electron-runtime-debug/references/mcp-setup.md)).

#### Migrating from `electron-debug` (Skill 1.x)

Install the new name using the command above in the same project/global scope and for the same agents as before. Update any MCP launcher path from `.../electron-debug/runtime/launch.cjs` to `.../electron-runtime-debug/runtime/launch.cjs`, then reload the host and verify the new launcher with `--verify`. After that, remove only this repository's old installation in that same scope; do not remove an unrelated skill with the same name. Update `$electron-debug` invocations and project instructions to `electron-runtime-debug`. MCP server name `electron-agent-debug` and all `electron_*` tools are unchanged.

### Option 2: Claude Code Plugin (Skill + MCP in One Step)

```text
/plugin marketplace add longhun12346/electron-agent-debug
/plugin install electron-runtime-debug@electron-agent-debug
```

On Claude Code 2.1.275+: `/plugin install electron-runtime-debug --marketplace longhun12346/electron-agent-debug` (run `/reload-plugins` when prompted).

Existing users should replace the old `electron-debug@electron-agent-debug` plugin with `electron-runtime-debug@electron-agent-debug`, rather than keeping both copies enabled.

<details>
<summary>Other Hosts (Codex, pi, DeepSeek Harness)</summary>

Copy the full `skill/electron-runtime-debug/` directory (including `runtime/` and `references/`) into:

| Host | Project-level | Global |
| --- | --- | --- |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| Codex, pi | `.agents/skills/` | `~/.agents/skills/` |
| DeepSeek Harness (dsh) | `.dsh/skills/` or `.agents/skills/` | `~/.dsh/skills/` or `~/.agents/skills/` |

Register MCP (with user consent):
- Codex: `codex mcp add electron-agent-debug -- node <skill-dir>/runtime/launch.cjs`
- pi: `pi mcp add electron-agent-debug --exposure direct -- node <skill-dir>/runtime/launch.cjs`
- dsh: see [MCP Setup](skill/electron-runtime-debug/references/mcp-setup.md).

</details>

### Launch Flags Cheat Sheet

Start your Electron app with debug ports (`<I>` for main, `<R>` for renderer):

| Setup | Command |
| --- | --- |
| `electron .` / built app | `electron . --inspect=<I> --remote-debugging-port=<R>` |
| `electron-vite` | `electron-vite dev --inspect <I> --remoteDebuggingPort <R>` (or env `V8_INSPECTOR_PORT=<I>` `REMOTE_DEBUGGING_PORT=<R>`) |
| `Electron Forge` | `electron-forge start --inspect-electron -- --remote-debugging-port=<R>` |

More setups (`vite-plugin-electron`, monorepo turbo) in [launch.md](skill/electron-runtime-debug/references/launch.md).

### Reliable Skill Triggering

Add one line to your Electron project's `CLAUDE.md` or `AGENTS.md`:

```markdown
When changing Electron main process, preload, or IPC, or investigating a blank window, crash, or runtime error, use the electron-runtime-debug skill to attach to the running app and verify instead of guessing from code.
```

## Boundaries & Platform Support

The scope summary above is the product boundary. This section records platform and data-handling limits that affect day-to-day use.

- **Platform verification**: The MCP runtime is smoke-tested in CI on Windows, macOS, and Linux. Native debugging is verified on Windows (`mcp-windbg` + `cdb`) and Linux (`gdb`/`lldb`), and on macOS only on a GitHub arm64 runner (`lldb`).
- **Loopback only**: Allows `127.0.0.1`, `::1`, and `localhost` only. Not for packaged apps or remote endpoints.
- **Non-invasive by default**: Does not start/stop/restart your app; attaches without injecting code unless `instrument: ["ipc" | "dialogs"]` is explicitly passed.
- **No redaction**: Outputs are size-bounded but **not redacted** (logs, eval results, titles, URLs may contain tokens/cookies). Use only on local dev apps without real production credentials.
- **Out of scope**: General desktop automation (drag, hover, shortcuts), network recording, profiling/heap snapshots, JS source breakpoints, and native dialog/menu mocks. Hidden/minimized windows cannot be screenshotted.

## Documentation

- [Chinese README (简体中文)](README.zh-CN.md)
- [Case Study: From JS Call to C++ Breakpoint](docs/case-study-native-debugging.md)
- [Requirements](docs/requirements.md) · [Architecture](docs/architecture.md) · [Community Comparison](docs/community-comparison.md)
- [Agent Skill](skill/electron-runtime-debug/SKILL.md) · [Contributing](CONTRIBUTING.md)

## Local Development

```bash
npm install
npm test
npm run lint
```

Real Electron examples: [examples/vue-vite-app](examples/vue-vite-app/README.md) and [examples/native-eval](examples/native-eval/README.md).
