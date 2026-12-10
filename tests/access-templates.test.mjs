import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { summarizeEvidence } from "../scripts/summarize-evidence.mjs";

const setup = new URL("../skill/electron-runtime-debug/references/mcp-setup.md", import.meta.url);
function substituted(text) {
  return text.replaceAll("<absolute-node-executable>", "C:/fixture/node with spaces/node.exe")
    .replaceAll("<absolute-installed-chrome-devtools-mcp.js>", "C:/fixture/provider with spaces/chrome-devtools-mcp.js")
    .replaceAll("<absolute-project-root>", "C:/fixture/project with spaces")
    .replaceAll("<actual-renderer-port>", "9001");
}
function checkProvider(server, port = 9001) {
  assert.equal(server.command, "C:/fixture/node with spaces/node.exe");
  assert.equal(server.args[0], "C:/fixture/provider with spaces/chrome-devtools-mcp.js");
  assert.equal(server.args[server.args.indexOf("--browserUrl") + 1], `http://127.0.0.1:${port}`);
  assert.equal(server.args.includes("--no-javascript-evaluation"), false);
  assert.ok(server.args.includes("--no-experimental-devtools"));
  assert.equal(server.env.CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS, "1");
  assert.equal(server.command.includes("npx"), false);
}

test("Claude project template is valid JSON with explicit endpoint and no fabricated host fields", async () => {
  const text = await readFile(setup, "utf8");
  const template = text.match(/```json\n([\s\S]*?)\n```/u)?.[1];
  assert.ok(template);
  const config = JSON.parse(substituted(template));
  assert.deepEqual(Object.keys(config), ["mcpServers"]);
  const server = config.mcpServers.chrome_devtools;
  checkProvider(server);
  assert.equal(server.args[server.args.indexOf("--workspace") + 1], "C:/fixture/project with spaces");
  assert.equal(server.type, "stdio");
  assert.equal(Object.hasOwn(server, "enabled_tools"), false);
  assert.equal(Object.hasOwn(server, "approval_policy"), false);
});

test("Codex has one reusable TOML template for separate local endpoints with exactly the daily development tools", async t => {
  const text = await readFile(setup, "utf8");
  const templates = [...text.matchAll(/```toml\n([\s\S]*?)\n```/gu)];
  assert.equal(templates.length, 1);
  const template = templates[0][1];
  const available = spawnSync("python3", ["-c", "import tomllib"], { encoding: "utf8", timeout: 5000 });
  if (available.status !== 0) {
    t.skip("Python 3.11+ tomllib is unavailable; TOML parsing was not verified");
    return;
  }
  const first = substituted(template);
  const second = first.replaceAll("mcp_servers.chrome_devtools", "mcp_servers.electron_debug_2").replace(":9001", ":9002");
  const parsed = spawnSync("python3", ["-c", "import sys,json,tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))"],
    { input: `${first}\n\n${second}`, encoding: "utf8", timeout: 5000 });
  assert.equal(parsed.status, 0, parsed.stderr);
  const config = JSON.parse(parsed.stdout);
  assert.deepEqual(Object.keys(config), ["mcp_servers"]);
  assert.deepEqual(Object.keys(config.mcp_servers), ["chrome_devtools", "electron_debug_2"]);
  const expected = ["list_pages", "select_page", "take_snapshot", "take_screenshot",
    "list_console_messages", "get_console_message", "click", "fill", "type_text", "press_key",
    "wait_for", "handle_dialog", "evaluate_script", "get_css_styles", "list_network_requests",
    "navigate_page", "hover"];
  for (const [name, port] of [["chrome_devtools", 9001], ["electron_debug_2", 9002]]) {
    const server = config.mcp_servers[name];
    checkProvider(server, port);
    assert.equal(server.args.includes("--workspace"), false);
    assert.equal(server.default_tools_approval_mode, "prompt");
    assert.equal(server.tool_timeout_sec, 60);
    assert.deepEqual([...server.enabled_tools].sort(), expected.sort());
  }
});

test("installed evidence example is accepted as declarations, not verified runtime proof", async () => {
  const text = await readFile(new URL("../skill/electron-runtime-debug/references/evidence.md", import.meta.url), "utf8");
  const template = text.match(/```json\n([\s\S]*?)\n```/u)?.[1];
  assert.ok(template);
  const record = JSON.parse(template);
  const report = summarizeEvidence([record]);
  assert.equal(report.verification, "NOT_PERFORMED");
  assert.equal(report.reportedCounts.app.PASS, 1);
  assert.equal(report.operations[0].correlations[0].basis, "unique-input");
});
