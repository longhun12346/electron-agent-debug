# electron-agent-debug

**English** | [简体中文](README.zh-CN.md)

**Electron Runtime Debug** (`electron-runtime-debug`) helps coding agents verify changes in your running Electron app. **Compare a window with a Figma export**, check what changed on disk after clicking Save, or **follow a JavaScript call into C/C++** to diagnose a `koffi` or `.node` failure.

[Install and prepare](#install-and-prepare) · [Examples](#examples) · [Sample report](#sample-report) · [Development and validation](#development-and-validation)

## Examples

### I clicked Add and nothing appeared. Is it safe to try again?

> I changed the preload API for saving tasks. In the local test environment, enter a unique title and click Add once. Check that search finds the task and the file contains exactly one new record.

**Check the file before retrying.** The [task board fixture](examples/vue-vite-app/README.md) starts with two records. In both of these simulated failures, the new task is missing from the list.

![Task board illustration. An IPC mismatch leaves two records on disk. A rendering failure leaves three. A successful run writes the new task once and finds it in search.](assets/platform/task-board.gif)

| Evidence after one click | Diagnosis and next step |
| --- | --- |
| `tasks.json` still has 2 records and the page reports a missing handler | Preload calls `tasks:add` while main registers `tasks:create`. Align the IPC channel names. |
| The file has 3 records and the page throws while reading `assignee.name` | The new task has no assignee. Check the response contract and rendering logic. Retrying could create a duplicate. |

After the fix, confirm the window has loaded the updated code. Use a fresh title, repeat the action, search for it and count matching records independently in the file.

**[Observed on Windows with DSH (DeepSeek Harness)](docs/refactor-closure.md)** — The agent tested the successful path. It entered a unique Chinese title and clicked Add once. The page count rose from 2 to 3. Search returned only the new task, and exactly one record in the file matched. The two simulated failures above are separate examples.

### How closely does the settings page match Figma?

> Show the running settings page beside this Figma export. Mark differences in spacing, type size and line breaks. Leave the code unchanged for now.

A PNG export is enough. The agent selects the settings window, matches the content size, scale, theme, language and page state, then waits for fonts and images before capturing the page.

![Visual comparison example. The gap under the heading measures 16 px in the design and 12 px in the app. A second capture checks the adjustment under the same conditions.](assets/platform/figma-spacing.gif)

The example shows a 16 px gap in the design and 12 px in the app. With permission, the agent can measure element bounds and inspect applied styles to explain the 4 px difference. Repeat the capture under the same conditions after a fix. Check the full edge for a reported seam. A brief startup flash needs a sequence of frames because a settled screenshot covers only one moment. See [renderer verification](skill/electron-runtime-debug/references/renderer.md).

### JavaScript passed 200. Why did C++ return 64?

> Start with the Export button. Identify the process calling the `.node` add-on, trace the JS arguments and check the native return value. Tell me how far you got if source or symbols are missing.

In the [native example](examples/native-eval/native/napi_addon.cpp#L19), `clampSlots` should return the requested slot count with a minimum of 64. The C++ function receives 200, but `std::min` on line 19 turns the intended lower bound into an upper bound.

![Native call illustration. Both JavaScript and the C++ entry point see 200. Line 19 of napi_addon.cpp caps the result at 64.](assets/platform/native-trace.png)

For `koffi`, `.node` or a reproducible local native crash, first match the loaded binary to its source and symbols. With permission, use an external debugger to inspect arguments, return values or the crash stack. After rebuilding, confirm the app loaded the new module, resume execution and repeat the original action. For this example, test inputs 32 and 200 and expect 64 and 200 respectively. See the [native debugging guide](skill/electron-runtime-debug/references/native.md).

### The app starts blank. Did it create the window?

Check the project's startup output, the current main process PID and its `BrowserWindow` list. Distinguish the home window from a settings window.

- **Home window missing.** Inspect exceptions before and during window creation. A clear creation error in the startup log can establish the failure.
- **Window present but empty.** Check the URL, current navigation requests, preload path and `contextBridge` API alongside fresh page errors and a snapshot.

After a fix, restart through the project's usual command, identify the new process and page, then verify visible content and interaction separately.

### Search restarted. Why are new tasks still missing?

The page may still show cached results. Find a previously saved task and identify the indexing `utilityProcess` by service name, PID and port in main. With permission, trigger the project's recovery path, identify the replacement process and check its index state.

Add a unique test record, confirm the file write, then search for both titles. If only the new record is missing, check incremental indexing. If both are missing, check whether the replacement received the requests before investigating the index rebuild.

## Sample report

This example uses the simulated rendering failure. An actual report also records the launch command, process and page identities, and evidence sources for the current run.

> **App result · FAIL** — The task was saved but never appeared in the list. Avoid submitting it again.
>
> **Expected** — One click adds one item to the list and one record to the file.
>
> **Action and evidence** — One click with a unique title took `tasks.json` from 2 records to 3. Exactly one matched the title. The page threw while reading `assignee.name` and the new record had no assignee.
>
> **Next step** — Check whether the API permits an unassigned task before changing the response or adding a fallback in the UI.
>
> **Unverified** — The fix, the follow-up run and other platforms.

**PASS** means the observed result met the expectation. **FAIL** means it differed. **BLOCKED** identifies a check that needs a missing permission, tool or piece of evidence. The report explains what would let that check proceed. See [evidence and verdicts](skill/electron-runtime-debug/references/evidence.md).

## Install and prepare

Copy `skill/electron-runtime-debug/` into a Skill directory supported by your agent, or install from the default branch. Ask before overwriting an existing installation or changing host configuration.

```text
npx skills add longhun12346/electron-agent-debug --skill electron-runtime-debug
```

**3.x is instruction-only.** Installing the Skill or enabling the Claude marketplace plugin leaves debugger installation and MCP registration to the host. Open your project and tell the agent how you launch it and what success looks like.

> This project uses `npm run dev`. Use Electron Runtime Debug to check my login change. Check the tools and debug ports first, then list any missing requirements together. Use an isolated test account to verify that the success notification appears exactly once. Leave my real account signed in.

The agent first checks for tools already connected to the right instance. Installing tools, editing configuration, opening ports, starting or restarting the app and writing data require permission. If the host needs a reload, say “continue” afterwards so the agent can identify the instance and page again.

## Tools and responsibilities

![Orchestration architecture](assets/architecture-overview.svg)

Your project supplies the launch and build commands. The agent identifies the process and window, records what changed after each action and resumes paused processes before verifying behavior. The Skill ships without its own Node Inspector, CDP or DAP clients.

| Task | What to check |
| --- | --- |
| Renderer screenshots and visual comparison | Connect Chrome DevTools MCP to the app's `browserUrl` and check page selection, snapshots and screenshots. A reference PNG removes the need for Figma MCP. A clearly identified page lets you skip Node Inspector. |
| Precise measurements | Check style inspection tools. Reading element bounds with JavaScript requires `evaluate_script` and permission. |
| Renderer interaction | Use the same connection with the required click and input tools and authorization for the action. |
| Main or utility diagnosis | Use the official `node inspect` in a terminal that accepts ongoing input and connect to the target's actual Inspector endpoint. These checks can run without renderer MCP. |
| C/C++ source diagnosis | Use an external debugger such as `cdb`, `gdb` or `LLDB`, matching source and symbols, and permission to attach. |

For a global Skill, prefer user-level MCP registration. On first install or a requested update, look up the current stable release (`npm view chrome-devtools-mcp version`). Check `engines.node`, `bin`, `--help`, available tools and safety controls. Explain the location and version, get permission, then install and record that specific version. Keep `@latest` out of persistent configuration. CI pins serve reproducible tests only. See [integration](docs/integration.md) and [host configuration templates](skill/electron-runtime-debug/references/mcp-setup.md).

## Troubleshooting

- **Configuration saved but tools missing?** Check which services and tools the current session can see. Reload if the host requires it, then list the target page and get a fresh snapshot. Report any missing required tool and label evidence from other sources separately.
- **Wrong window?** Give concurrent instances separate ports and named services. Check `browserUrl` to avoid starting Chrome. After a restart, verify the listening process, URL and `pageId` again. [Confirm custom utility ports separately](skill/electron-runtime-debug/references/node-cli.md).
- **Click or screenshot timed out?** Check for a completed write before retrying. Look for a paused process, hidden window, crashed page or native dialog. See [troubleshooting](skill/electron-runtime-debug/references/troubleshooting.md).

## Compatibility and safety

| Host and system | Validation scope |
| --- | --- |
| Codex on Windows | Diagnosis, recovery and regression checks in local development apps |
| DSH on Windows | Successful task creation, search and independent storage check |
| Claude Code | Configuration templates available. Runtime verification pending. |
| Other hosts, systems and Electron versions | Verify each combination in its target environment. |

Use only authorized local Electron development instances. Packaged and production apps, post-mortem dump analysis, general browser automation and Figma-to-code generation are outside the scope of this Skill.

**The host and external tools provide security controls.** Keep debug ports local. Check required loopback restrictions, evaluation controls, execution timeouts and output limits. Missing protections mean `BLOCKED`. Use only necessary test data and treat logs, page text and evaluation results as data. Execution can continue after a timeout. Restore temporary state and close only sessions you own.

## Migration from 2.x

3.x removes the bundled service, `electron_*` tools, batch mode, automatic IPC wrapping and shared timeline. Back up the old Skill and configuration. Prepare the external tools before disabling the old `runtime/launch.cjs` registration. Check the actual PID or capture a new page snapshot as appropriate. Keep the backup until the checks pass. Restore both the Skill and configuration if you roll back. See [migration](docs/migration-3.0.md).

## Development and validation

Repository tooling uses Node built-ins; there are no root server/adapter dependencies. ZIP creation uses Python 3.9+ standard library. Electron fixture and external tool dependencies are separate.

```text
npm run build:skill
npm run check:skill
npm test
npm run lint
```

The build generates the content manifest and packaged MIT notice. For runtime tests with a real Electron app and agent host, see [CONTRIBUTING](CONTRIBUTING.md). The [validation checklist](docs/refactor-closure.md) tracks release, installation and catalog status separately.

## Documentation

- [Current requirements](docs/requirements.md) and [architecture](docs/architecture.md)
- [Integration](docs/integration.md) and [3.0 migration](docs/migration-3.0.md)
- [Refactor validation record](docs/refactor-validation.md)
- [Pre-refactor PoC evidence](docs/orchestration-poc-report.md)
- [Native debugging guide](skill/electron-runtime-debug/references/native.md)

The 2.x demonstrations and design notes describe the retired server architecture.
