import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { NodeCliFixture } from "../vue-vite-app/tool-fixture.mjs";
import { stopTree } from "../vue-vite-app/support.mjs";
import { startScenarioApp } from "./app-launch.mjs";
import { eventsFromCodexRollout, parseCodexRollout, scenarios, selectCodexRollout, verifyHealthyHost } from "./scenarios.mjs";

async function rolloutFiles(directory) {
  const found = [];
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch (error) { if (error.code === "ENOENT") return found; throw error; }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await rolloutFiles(full));
    else if (entry.isFile() && /^rollout-.*\.jsonl$/u.test(entry.name)) found.push(full);
  }
  return found;
}

async function removeTemporary(directory, prefix) {
  const actual = await realpath(directory);
  assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
  assert.ok(path.basename(actual).startsWith(prefix));
  await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

const [host, executable = host, ...extra] = process.argv.slice(2);
if (host !== "codex" || extra.length) throw new Error("usage: smoke.mjs codex [installed-codex-executable]; current automated host scenario is healthy");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cli = process.env.CHROME_DEVTOOLS_CLI_ENTRY;
if (!cli) throw new Error("Provide an approved CHROME_DEVTOOLS_CLI_ENTRY");
const mcp = path.join(path.dirname(cli), "chrome-devtools-mcp.js");
const temporary = await mkdtemp(path.join(tmpdir(), "electron-host-test-"));
const codexHome = await mkdtemp(path.join(tmpdir(), "electron-host-codex-"));
await cp(path.join(root, "skill/electron-runtime-debug"), path.join(temporary, ".agents/skills/electron-runtime-debug"), { recursive: true });
const running = await startScenarioApp(scenarios.healthy);
const title = `agent-${randomUUID().slice(0, 8)}-中文`;
const trace = path.join(temporary, "mcp.jsonl");
let hostProcess, timer, probe;
let stdout = "", stderr = "", stdoutTruncated = false, failure;
let rolloutPath, rolloutText = "";
try {
  probe = await new NodeCliFixture(running.endpoints.mainUrl).ready();
  const mainPid = await probe.query("process.pid");
  const windows = await probe.query('process.mainModule.require("electron").BrowserWindow.getAllWindows().map(w=>({title:w.getTitle(),url:w.webContents.getURL()}))');
  await probe.close(); probe = undefined; // never control one PID concurrently
  assert.equal(windows.length, 1);
  const args = [path.join(root, "examples/host-e2e/mcp-trace.mjs"), mcp, trace,
    "--browserUrl", running.endpoints.browserUrl, "--no-usage-statistics", "--no-performance-crux"];
  const config = `{chrome-devtools={command=${JSON.stringify(process.execPath)},args=${JSON.stringify(args)},default_tools_approval_mode="approve",startup_timeout_sec=30}}`;
  const skill = await readFile(path.join(temporary, ".agents/skills/electron-runtime-debug/SKILL.md"), "utf8");
  const prompt = `${scenarios.healthy.prompt}
This app was started through its own electron-vite dev --watch entry. Main URL: ${running.endpoints.mainUrl}.
Chrome DevTools MCP is configured for ${running.endpoints.browserUrl}. Add exactly one "${title}" task and search it.
Do not change source/config, register tools, read credentials, start/stop apps or use another debug client.
Send each Node CLI query separately. Wait for its actual result and the subsequent debug> in the same persistent terminal before another query or .exit; never batch exec(...) and .exit in one stdin write.
The installed Skill is supplied explicitly here:\n${skill}`;
  const options = ["exec", "--skip-git-repo-check", "--json", "--color", "never", "-C", temporary,
    "-s", "workspace-write", "-c", `mcp_servers=${config}`,
    "-c", `projects={${JSON.stringify(temporary)}={trust_level="trusted"}}`,
    "-c", 'approval_policy="never"', "-c", "sandbox_workspace_write.network_access=true", prompt];
  hostProcess = spawn(executable, options, { cwd: temporary, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CODEX_HOME: codexHome }, detached: process.platform !== "win32", windowsHide: true });
  hostProcess.stdout.setEncoding("utf8");
  hostProcess.stderr.setEncoding("utf8");
  hostProcess.stdout.on("data", chunk => {
    const next = stdout + chunk;
    stdoutTruncated ||= next.length > 1_000_000;
    stdout = next.slice(-1_000_000);
  });
  hostProcess.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-20_000); });
  const code = await new Promise((resolve, reject) => {
    timer = setTimeout(() => { stopTree(hostProcess).catch(() => {}); reject(new Error("Agent evaluation exceeded 300 seconds")); }, 300_000);
    hostProcess.once("error", reject); hostProcess.once("exit", resolve);
  });
  clearTimeout(timer);
  assert.equal(code, 0, "Host process failed; inspect private local diagnostics");
  assert.equal(stdoutTruncated, false, "Host event log exceeded the audit bound; retained tail is diagnostic only");
  // The --json item stream has no host-session boundaries; use the persisted rollout written under CODEX_HOME.
  const stream = stdout.trim() ? stdout.trim().split("\n").map(line => JSON.parse(line)) : [];
  const sessionId = stream.find(event => event.type === "thread.started" && event.thread_id)?.thread_id ??
    stream.find(event => event.type === "session_configured" && event.session_id)?.session_id;
  rolloutPath = selectCodexRollout(await rolloutFiles(path.join(codexHome, "sessions")), sessionId);
  try { rolloutText = await readFile(rolloutPath, "utf8"); }
  catch (error) { throw new Error("Missing prerequisite: cannot read this session's Codex rollout (" + error.message + ")"); }
  const events = eventsFromCodexRollout(parseCodexRollout(rolloutText));
  const traffic = (await readFile(trace, "utf8")).trim().split("\n").map(JSON.parse);
  const tasks = JSON.parse(await readFile(path.join(running.app.dataDir, "tasks.json"), "utf8"));
  verifyHealthyHost({ events, traffic, mainPid, pageUrl: windows[0].url, title, tasks });
  console.log(JSON.stringify({ host, scenario: "healthy", result: "PASS", scope: "native host tools plus independent app facts" }));
} catch (error) {
  failure = error;
  console.error(`Host evaluation did not pass; local evidence: ${temporary}`);
  throw error;
} finally {
  clearTimeout(timer);
  const controllers = await Promise.allSettled([
    probe?.close(), hostProcess?.pid ? stopTree(hostProcess) : Promise.resolve(),
  ]);
  const cleanup = await Promise.allSettled([
    running.stop(),
    writeFile(path.join(temporary, "host-events.jsonl"), stdout),
    writeFile(path.join(temporary, "host-stderr.log"), `${stderr}${failure ? `\n${failure.message}\n` : ""}`),
    rolloutText ? writeFile(path.join(temporary, "codex-rollout.jsonl"), rolloutText) : Promise.resolve(),
    removeTemporary(codexHome, "electron-host-codex-"),
  ]);
  const errors = [...controllers, ...cleanup].filter(result => result.status === "rejected").map(result => result.reason);
  if (errors.length) {
    console.error(`Host evaluation cleanup/diagnostic failures: ${errors.map(error => error.message).join("; ")}`);
    if (!failure) throw new AggregateError(errors, "Host evaluation cleanup failed");
  }
  // Private model/tool diagnostics remain for audit; never print credentials or treat them as a release artifact.
}
