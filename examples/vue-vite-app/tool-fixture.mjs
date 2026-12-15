// Scripted regression drivers only; not shipped in the Skill or used as an Agent fallback.
// Both providers are their official public CLIs. No Inspector/CDP/MCP wire protocol is implemented.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { stopChild, fixtureEnvironment, waitUntil, discovery } from "./support.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export function chromeEntry() {
  const entry = process.env.CHROME_DEVTOOLS_CLI_ENTRY;
  if (!entry || !existsSync(entry)) {
    throw new Error("CHROME_DEVTOOLS_CLI_ENTRY must identify an approved, installed Chrome DevTools MCP CLI");
  }
  return path.resolve(entry);
}

export class RendererFixture {
  constructor(entry = chromeEntry()) { this.entry = entry; this.sessionId = randomUUID(); this.calls = []; }
  command(name, args = [], timeout = 30_000) {
    const result = spawnSync(process.execPath, [this.entry, name, ...args, "--sessionId", this.sessionId],
      { cwd: root, env: fixtureEnvironment({ CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS: "1", CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: "1" }),
        encoding: "utf8", timeout, windowsHide: true });
    const params = {};
    if (["take_snapshot", "click", "fill", "press_key", "take_screenshot", "list_console_messages",
      "navigate_page", "close_page", "handle_dialog", "type_text", "select_page"].includes(name)) {
      params.pageId = Number(args[0]);
    }
    if (["click", "fill"].includes(name)) params.uid = args[1];
    if (name === "fill") params.value = args[2];
    if (name === "press_key") params.key = args[1];
    if (name === "handle_dialog") params.action = args[1];
    if (name === "type_text") params.text = args[1];
    if (name === "select_page" && args.includes("--bringToFront=true")) params.bringToFront = true;
    if (name === "evaluate_script") {
      params.function = args[0];
      params.pageId = Number(args[args.indexOf("--pageId") + 1]);
    }
    const ok = !result.error && result.status === 0;
    this.calls.push({ name, args: params, text: result.stdout ?? "", ok });
    if (!ok) throw new Error(`Official Chrome CLI ${name} failed: ${result.error?.message ??
      `${result.stderr ?? ""}\n${result.stdout ?? ""}`.slice(-1500)}`);
    return result.stdout;
  }
  start(url, extraArgs = []) {
    // Official lifecycle can spend 60s on stop/response plus separate 10s PID/ready waits.
    // Keep this distinct from the 30s business-call deadline.
    return this.command("start", ["--browserUrl", url, "--headless=false", "--allowUnrestrictedPaths=false",
      "--usageStatistics=false", "--performanceCrux=false", ...extraArgs], 90_000);
  }
  stop() { return this.command("stop", [], 90_000); }
  snapshot(pageId) { return this.command("take_snapshot", [String(pageId)]); }
  evaluate(pageId, fn) {
    const text = this.command("evaluate_script", [fn, "--pageId", String(pageId), "--waitForStableDom=false"]);
    const json = text.match(/```json\r?\n([\s\S]*?)\r?\n```/u)?.[1];
    if (!json) throw new Error("Official Chrome CLI evaluation returned no JSON value");
    return JSON.parse(json);
  }
  page(title = "Task Board") {
    const text = this.command("list_pages");
    const rows = text.split("\n").filter(line => line.includes(`: ${title} (`));
    if (rows.length !== 1) throw new Error(`Expected exactly one ${title} page`);
    return Number(rows[0].match(/^(\d+):/u)[1]);
  }
  uid(pageId, role, name) {
    const text = this.snapshot(pageId);
    const row = text.split("\n").find(line => line.includes(`${role} "${name}"`));
    if (!row) throw new Error(`Element missing: ${role} ${name}`);
    return row.match(/uid=(\S+)/u)[1];
  }
  fill(pageId, role, label, value) { return this.command("fill", [String(pageId), this.uid(pageId, role, label), value]); }
  click(pageId, label) { return this.command("click", [String(pageId), this.uid(pageId, "button", label)]); }
}

export class NodeCliFixture {
  constructor(endpoint) {
    const url = new URL(endpoint);
    this.child = spawn(process.execPath, ["inspect", `${url.hostname}:${url.port}`],
      { stdio: ["pipe", "pipe", "pipe"], env: fixtureEnvironment(), windowsHide: true });
    this.output = "";
    this.failure = undefined;
    this.paused = false;
    this.queries = [];
    this.child.stdout.on("data", chunk => { this.output = (this.output + chunk).slice(-64_000); });
    this.child.stderr.on("data", chunk => { this.output = (this.output + chunk).slice(-64_000); });
    this.child.on("error", error => { this.failure = error; });
    this.child.stdin.on("error", error => { this.failure = error; });
  }
  async ready() {
    await waitUntil(() => {
      if (this.failure) throw this.failure;
      if (this.child.exitCode !== null) throw new Error(`Official Node CLI exited: ${this.output.slice(-1000)}`);
      return this.output;
    }, text => text.includes("debug>"), "Node CLI prompt", 10_000);
    return this;
  }
  async query(expression) {
    const marker = randomUUID().replaceAll("-", "");
    const envelope = `(() => { try { return {ok:true,value:(${expression})}; } catch(error) { return {ok:false,error:String(error)}; } })()`;
    const code = `${JSON.stringify(marker + ":")} + Buffer.from(JSON.stringify(${envelope})).toString("base64")`;
    this.child.stdin.write(`exec(${JSON.stringify(code)})\n`);
    const pattern = new RegExp(`${marker}:([A-Za-z0-9+/=]+)`);
    const result = await waitUntil(() => {
      if (this.failure) throw this.failure;
      return this.output.match(pattern)?.[1];
    }, Boolean, "Node CLI value", 5000);
    const decoded = JSON.parse(Buffer.from(result, "base64").toString("utf8"));
    if (!decoded.ok) throw new Error(`Official Node CLI target evaluation failed: ${decoded.error}`);
    const value = decoded.value;
    this.queries.push({ expression, value: structuredClone(value) });
    return value;
  }
  async pause() {
    this.output = "";
    this.resumeMarker = randomUUID();
    this.child.stdin.write(`exec(${JSON.stringify(`debugger; ${JSON.stringify(this.resumeMarker)}`)})\n`);
    try { await waitUntil(() => this.output, text => text.includes("break in"), "Node CLI pause", 5000); }
    catch (error) { throw new Error(`${error.message}; Node CLI output tail: ${this.output.slice(-1000)}`); }
    this.paused = true;
  }
  async resume() {
    if (!this.paused) return;
    this.output = "";
    this.child.stdin.write("cont\n");
    try { await waitUntil(() => this.output, text => text.includes(`'${this.resumeMarker}'`), "Node CLI resume", 5000); }
    catch (error) { throw new Error(`${error.message}; Node CLI output tail: ${this.output.slice(-1000)}`); }
    this.paused = false;
  }
  async close() {
    await this.resume();
    await stopChild(this.child, () => this.child.stdin.end(".exit\n"));
  }
}

export async function activateUtility(pid, port) {
  if (await discovery(9229)) throw new Error("Default 9229 has a target; refusing a PID-only connection to an unrelated process");
  const result = spawnSync(process.execPath, ["inspect", "-p", String(pid)],
    { env: fixtureEnvironment(), encoding: "utf8", timeout: 12_000, windowsHide: true });
  if (result.status === 0) throw new Error("Unexpected PID-only success; expected the fixture's custom port");
  await waitUntil(() => discovery(port), Array.isArray, "utility activation on its actual port", 5000);
}
