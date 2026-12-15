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
  const server = config.mcpServers["chrome-devtools"];
  checkProvider(server);
  assert.equal(server.args[server.args.indexOf("--workspace") + 1], "C:/fixture/project with spaces");
  assert.equal(server.type, "stdio");
  assert.equal(Object.hasOwn(server, "enabled_tools"), false);
  assert.equal(Object.hasOwn(server, "approval_policy"), false);
});

test("Codex has one reusable TOML template for separate local endpoints with exactly the daily development tools", async () => {
  const text = await readFile(setup, "utf8");
  const templates = [...text.matchAll(/```toml\n([\s\S]*?)\n```/gu)];
  assert.equal(templates.length, 1);
  const template = templates[0][1];
  const probe = command => {
    const result = spawnSync(command, ["-c", "import sys, tomllib; sys.exit(0 if sys.version_info >= (3, 11) else 1)"],
      { encoding: "utf8", timeout: 5000 });
    return !result.error && result.status === 0;
  };
  const interpreter = ["python3", "python"].find(probe);
  assert.ok(interpreter,
    "Python 3.11+ with tomllib is required to verify the TOML template; neither python3 nor python qualifies. " +
    "Install Python 3.11+ on PATH as python3 or python (CI installs it with actions/setup-python before npm test).");
  const first = substituted(template);
  const second = first.replaceAll("mcp_servers.chrome-devtools", "mcp_servers.chrome-devtools-2").replace(":9001", ":9002");
  const parsed = spawnSync(interpreter, ["-c", "import sys,json,tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))"],
    { input: `${first}\n\n${second}`, encoding: "utf8", timeout: 5000 });
  assert.equal(parsed.status, 0, parsed.stderr);
  const config = JSON.parse(parsed.stdout);
  assert.deepEqual(Object.keys(config), ["mcp_servers"]);
  assert.deepEqual(Object.keys(config.mcp_servers), ["chrome-devtools", "chrome-devtools-2"]);
  const expected = ["list_pages", "select_page", "take_snapshot", "take_screenshot",
    "list_console_messages", "get_console_message", "click", "fill", "type_text", "press_key",
    "wait_for", "handle_dialog", "evaluate_script", "get_css_styles", "list_network_requests",
    "navigate_page", "hover"];
  for (const [name, port] of [["chrome-devtools", 9001], ["chrome-devtools-2", 9002]]) {
    const server = config.mcp_servers[name];
    checkProvider(server, port);
    assert.equal(server.args.includes("--workspace"), false);
    assert.equal(server.default_tools_approval_mode, "prompt");
    assert.equal(server.tool_timeout_sec, 60);
    assert.deepEqual([...server.enabled_tools].sort(), expected.sort());
  }
});

test("DSH profile template inserts a stdio Chrome DevTools MCP server with explicit paths, flags and timeouts", async () => {
  const text = await readFile(setup, "utf8");
  const blocks = [...text.matchAll(/```yaml\n([\s\S]*?)\n```/gu)];
  assert.equal(blocks.length, 1);
  const template = blocks[0][1];
  assert.match(template, /^- insert:\s*$/mu);
  assert.match(template, /^\s+- id: mcp-server-chrome-devtools\s*$/mu);
  assert.match(template, /^\s+name: '@deepseek-ai\/dsh-mcp-manager\/server'\s*$/mu);
  assert.match(template, /^\s+serverName: chrome-devtools\s*$/mu);
  assert.match(template, /^\s+transport: stdio\s*$/mu);
  assert.match(template, /^\s+command: '<absolute-node-executable>'\s*$/mu);
  assert.match(template, /^\s+startupTimeoutMs: 90000\s*$/mu);
  assert.match(template, /^\s+toolCallTimeoutMs: 60000\s*$/mu);
  assert.match(template, /^\s+toolLoading: on-demand\s*$/mu);
  assert.match(template, /^\s+CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: '1'\s*$/mu);
  for (const placeholder of ["<absolute-node-executable>", "<absolute-installed-chrome-devtools-mcp.js>", "<actual-renderer-port>"]) {
    assert.ok(template.includes(placeholder), `DSH template is missing placeholder ${placeholder}`);
  }
  assert.doesNotMatch(template.replaceAll("127.0.0.1", "<loopback>"), /@latest|\bnpx\b|\b\d+\.\d+\.\d+\b/u);

  const config = substituted(template);
  assert.match(config, /^\s+command: 'C:\/fixture\/node with spaces\/node\.exe'\s*$/mu);
  for (const arg of [
    "- 'C:/fixture/provider with spaces/chrome-devtools-mcp.js'",
    "- '--browserUrl'",
    "- 'http://127.0.0.1:9001'",
    "- '--no-experimental-devtools'",
    "- '--no-usage-statistics'",
    "- '--no-performance-crux'",
  ]) assert.ok(config.includes(arg), `DSH template is missing argument ${arg}`);
  assert.equal(config.includes("--workspace"), false);
  assert.equal(config.includes("--no-javascript-evaluation"), false);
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
