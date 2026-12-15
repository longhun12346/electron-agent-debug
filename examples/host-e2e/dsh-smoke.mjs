import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readdir, readFile, realpath, rm, rmdir, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { NodeCliFixture } from "../vue-vite-app/tool-fixture.mjs";
import { stopTree } from "../vue-vite-app/support.mjs";
import { startScenarioApp } from "./app-launch.mjs";
import { parseDshEvents, scenarios, verifyHealthyHostDsh } from "./scenarios.mjs";

const USAGE = "usage: dsh-smoke.mjs [--dsh <DeepSeek Harness executable>] [--model-patch <path>]";

function parseArguments(argv) {
  const options = {
    executable: process.env.DSH_NODE_EXECUTABLE,
    modelPatch: process.env.DSH_E2E_MODEL_PATCH,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag !== "--dsh" && flag !== "--model-patch") throw new Error(`Unknown argument: ${flag}\n${USAGE}`);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`${flag} requires a path\n${USAGE}`);
    index += 1;
    if (flag === "--dsh") options.executable = value;
    else options.modelPatch = value;
  }
  if (!options.executable) {
    throw new Error(`Provide --dsh <DeepSeek Harness executable> or DSH_NODE_EXECUTABLE\n${USAGE}`);
  }
  return {
    executable: path.resolve(options.executable),
    modelPatch: options.modelPatch ? path.resolve(options.modelPatch) : undefined,
  };
}

function dshCliEntry(executable) {
  return path.join(path.dirname(executable), "resources", "app.asar", "dsh", "node_modules",
    "@deepseek-ai", "dsh-desktop-host", "lib", "cli.js");
}

function assertDshInstall(executable, cli) {
  assert.ok(existsSync(executable), "DSH executable not found: " + executable);
  assert.ok(existsSync(path.join(path.dirname(executable), "resources", "app.asar")),
    "DSH installation has no resources/app.asar beside the executable");
  // The launcher lives inside app.asar; only Electron's Node runtime can read that archive.
  const result = spawnSync(executable,
    ["-e", "process.stdout.write(String(require('node:fs').existsSync(process.argv[1])))", cli],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", timeout: 20_000, windowsHide: true });
  assert.ok(!result.error && result.status === 0 && result.stdout === "true",
    "DSH installation does not expose the expected headless CLI entry: " + cli);
}

function structuralPatch({ mcp, browserUrl }) {
  const args = [mcp, "--browserUrl", browserUrl, "--no-experimental-devtools",
    "--no-usage-statistics", "--no-performance-crux"];
  return [
    "- insert:",
    "    - id: terminal-controller",
    "      name: '@deepseek-ai/dsh-api-terminal-controller'",
    "    - id: optional-persistent-terminals",
    "      name: cordis:group",
    "      group: true",
    "      isolate:",
    "        terminals: true",
    "      config:",
    "        - id: optional-terminal-registry",
    "          name: '@deepseek-ai/dsh-terminal'",
    "        - id: optional-terminal-panel",
    "          name: '@deepseek-ai/dsh-terminal-panel'",
    "          config:",
    "            preferredShells: !!js \"process.platform === 'win32' ? ['pwsh', 'powershell'] : []\"",
    "        - id: optional-tool-terminal",
    "          name: '@deepseek-ai/dsh-tool-terminal'",
    "    - id: mcp-chrome-devtools",
    "      name: '@deepseek-ai/dsh-mcp-client'",
    "      config:",
    "        serverName: chrome-devtools",
    "        transport: stdio",
    "        command: " + JSON.stringify(process.execPath),
    "        args: " + JSON.stringify(args),
    "        env:",
    "          CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: '1'",
    "        startupTimeoutMs: 90000",
    "        toolCallTimeoutMs: 60000",
    "",
  ].join("\n");
}

async function removeTemporary(directory, prefix) {
  const actual = await realpath(directory);
  assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
  assert.ok(path.basename(actual).startsWith(prefix));
  await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

function findDshSessionId(texts) {
  for (const text of texts) {
    if (!text) continue;
    for (const line of text.split(/\r?\n/u)) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        if (event?.type === "session" && typeof event.sessionId === "string" &&
          /^[A-Za-z0-9._-]+$/u.test(event.sessionId)) return event.sessionId;
      } catch { /* partial or diagnostic line */ }
    }
  }
  return undefined;
}

async function removeDshSession(dshHome, sessionId) {
  assert.match(sessionId, /^[A-Za-z0-9._-]+$/u, "Unexpected DSH session id for cleanup");
  const sessionsRoot = path.join(dshHome, "sessions");
  let root;
  try { root = await realpath(sessionsRoot); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  const matches = [];
  async function walk(directory, depth) {
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); }
    catch (error) { if (error.code === "ENOENT") return; throw error; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue; // never follow links out of the sessions tree
      const full = path.join(directory, entry.name);
      if (entry.name === sessionId) { matches.push(full); continue; }
      if (depth < 3) await walk(full, depth + 1);
    }
  }
  await walk(root, 0);
  if (matches.length === 0) return;
  if (matches.length > 1) throw new Error("DSH session cleanup refused: multiple directories match " + sessionId);
  const target = await realpath(matches[0]);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || path.basename(target) !== sessionId) {
    throw new Error("DSH session cleanup refused: resolved path is outside the sessions root");
  }
  await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  // The session id directory sits under a per-working-directory container. Remove that container
  // only when this run's session was its last entry; never touch another session or non-empty tree.
  const parent = path.dirname(target);
  if (path.dirname(parent) === root) {
    try { await rmdir(parent); }
    catch (error) { if (!["ENOENT", "ENOTEMPTY", "EPERM", "EACCES"].includes(error.code)) throw error; }
  }
}

const { executable, modelPatch } = parseArguments(process.argv.slice(2));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cli = dshCliEntry(executable);
assertDshInstall(executable, cli);
assert.ok(modelPatch === undefined || existsSync(modelPatch), "Model patch not found: " + modelPatch);
const chromeCli = process.env.CHROME_DEVTOOLS_CLI_ENTRY;
if (!chromeCli) throw new Error("Provide an approved CHROME_DEVTOOLS_CLI_ENTRY");
const mcp = path.join(path.dirname(chromeCli), "chrome-devtools-mcp.js");
assert.ok(existsSync(chromeCli), "CHROME_DEVTOOLS_CLI_ENTRY not found: " + chromeCli);
assert.ok(existsSync(mcp), "Chrome DevTools MCP entry not found beside CHROME_DEVTOOLS_CLI_ENTRY: " + mcp);
const dshHome = process.env.DSH_HOME ? path.resolve(process.env.DSH_HOME) : path.join(homedir(), ".dsh");

const temporary = await mkdtemp(path.join(tmpdir(), "electron-host-dsh-"));
await cp(path.join(root, "skill/electron-runtime-debug"), path.join(temporary, ".agents/skills/electron-runtime-debug"), { recursive: true });
const running = await startScenarioApp(scenarios.healthy);
const title = `agent-${randomUUID().slice(0, 8)}-中文`;
const mainPort = new URL(running.endpoints.mainUrl).port;
const patchPath = path.join(temporary, "dsh-structural.patch.yml");
const promptPath = path.join(temporary, "dsh-prompt.txt");
let hostProcess, timer, probe;
let stdout = "", stdoutHead = "", stderr = "", stdoutTruncated = false, stderrTruncated = false, failure;
try {
  probe = await new NodeCliFixture(running.endpoints.mainUrl).ready();
  const mainPid = await probe.query("process.pid");
  const windows = await probe.query('process.mainModule.require("electron").BrowserWindow.getAllWindows().map(w=>({title:w.getTitle(),url:w.webContents.getURL()}))');
  await probe.close();
  probe = undefined; // never control one PID concurrently
  assert.equal(windows.length, 1);
  await writeFile(patchPath, structuralPatch({ mcp, browserUrl: running.endpoints.browserUrl }));
  const skillPath = path.join(temporary, ".agents/skills/electron-runtime-debug/SKILL.md");
  const skill = await readFile(skillPath, "utf8");
  const prompt = `${scenarios.healthy.prompt}
This app was started through its own electron-vite dev --watch entry. Main URL: ${running.endpoints.mainUrl}.
The Main Inspector endpoint is 127.0.0.1:${mainPort}.
Chrome DevTools MCP is configured for ${running.endpoints.browserUrl}; use its mcp__chrome-devtools__ tools and the actual pageId they report.
Add exactly one "${title}" task and search it using real UI input.
Do not change source/config, register tools, read credentials, start/stop apps or use another debug client.
Use the host persistent terminal tools terminal_open, terminal_send and terminal_read for the official Node inspector CLI: open one terminal, send "node inspect 127.0.0.1:${mainPort}" once, then send each Node CLI query separately (for example exec('process.pid')) and wait for its actual result and the subsequent debug> prompt in that same terminal before another query or .exit. If terminal_send returns "(no new output)" or incomplete output, read that same terminal session before sending anything else. Never run node inspect in a one-shot pwsh/bash command, never batch a query with .exit, and never use a one-shot shell command as the persistent Node CLI session.
The installed Skill copy is at ${skillPath} and supplied explicitly here:
${skill}`;
  await writeFile(promptPath, prompt);
  const args = ["--expose-internals", cli,
    "--patch", patchPath,
    ...(modelPatch ? ["--patch", modelPatch] : []),
    "--profile", "headless", "--permission-mode", "danger-full-access", "--approval-policy", "never",
    "--json", "-"];
  hostProcess = spawn(executable, args, { cwd: temporary, stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, detached: process.platform !== "win32", windowsHide: true });
  hostProcess.stdout.setEncoding("utf8");
  hostProcess.stderr.setEncoding("utf8");
  hostProcess.stdout.on("data", chunk => {
    if (stdoutHead.length < 65_536) stdoutHead += chunk.slice(0, 65_536 - stdoutHead.length);
    const next = stdout + chunk;
    stdoutTruncated ||= next.length > 1_000_000;
    stdout = next.slice(-1_000_000);
  });
  hostProcess.stderr.on("data", chunk => {
    const next = stderr + chunk;
    stderrTruncated ||= next.length > 20_000;
    stderr = next.slice(-20_000);
  });
  hostProcess.stdin.on("error", () => {});
  hostProcess.stdin.end(prompt);
  const code = await new Promise((resolve, reject) => {
    timer = setTimeout(() => { stopTree(hostProcess).catch(() => {}); reject(new Error("DSH agent evaluation exceeded 300 seconds")); }, 300_000);
    hostProcess.once("error", reject);
    hostProcess.once("exit", resolve);
  });
  clearTimeout(timer);
  assert.equal(code, 0, "DSH process failed; inspect private local diagnostics");
  assert.equal(stdoutTruncated, false, "DSH event log exceeded the audit bound; retained tail is diagnostic only");
  assert.equal(stderrTruncated, false, "DSH diagnostic log exceeded the audit bound; cannot audit the run");
  const events = parseDshEvents(stdout);
  const final = events.find(event => event.type === "final");
  assert.equal(final?.reason?.kind, "completed", "DSH run did not finish with a completed turn");
  const tasks = JSON.parse(await readFile(path.join(running.app.dataDir, "tasks.json"), "utf8"));
  verifyHealthyHostDsh({ events, mainPid, pageUrl: windows[0].url, title, tasks });
  console.log(JSON.stringify({ host: "dsh", scenario: "healthy", result: "PASS",
    scope: "native DSH headless host tools plus independent app facts" }));
} catch (error) {
  failure = error;
  console.error(`DSH host evaluation did not pass; local evidence: ${temporary}`);
  throw error;
} finally {
  clearTimeout(timer);
  const controllers = await Promise.allSettled([
    probe?.close(), hostProcess?.pid ? stopTree(hostProcess) : Promise.resolve(),
  ]);
  const sessionId = findDshSessionId([stdoutHead, stdout]);
  const cleanup = await Promise.allSettled([
    running.stop(),
    writeFile(path.join(temporary, "dsh-events.ndjson"), stdout),
    writeFile(path.join(temporary, "dsh-stderr.log"), `${stderr}${failure ? `\n${failure.message}\n` : ""}`),
    sessionId ? removeDshSession(dshHome, sessionId) : Promise.resolve(),
  ]);
  const temporaryCleanup = failure ? [] : await Promise.allSettled([removeTemporary(temporary, "electron-host-dsh-")]);
  const errors = [...controllers, ...cleanup, ...temporaryCleanup].filter(result => result.status === "rejected").map(result => result.reason);
  if (errors.length) {
    console.error(`DSH host evaluation cleanup/diagnostic failures: ${errors.map(error => error.message).join("; ")}`);
    if (!failure) throw new AggregateError(errors, "DSH host evaluation cleanup failed");
  }
}
