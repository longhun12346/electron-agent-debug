import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
async function markdown(directory) {
  const result = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const name = path.join(directory, item.name);
    if (item.isDirectory()) result.push(...await markdown(name));
    else if (item.name.endsWith(".md")) result.push(name);
  }
  return result;
}
function markdownLinkTargets(text) {
  return [
    ...[...text.matchAll(/\[[^\]]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)/gu)].map(match => match[1] ?? match[2]),
    ...[...text.matchAll(/^\s*\[[^\]]+\]:\s*(?:<([^>\n]+)>|(\S+))/gmu)].map(match => match[1] ?? match[2]),
  ].filter(href => !/^(?:https?:|mailto:|#)/iu.test(href));
}
function decodeLinkTarget(href) {
  try { return { decoded: decodeURIComponent(href.split("#")[0]) }; }
  catch { return { error: "invalid percent-encoding" }; }
}

test("current README, docs and installed Skill references point to real files", async () => {
  const files = [
    ...await markdown(path.join(root, "docs")),
    ...await markdown(path.join(root, "skill/electron-runtime-debug")),
    ...["README.md", "README.zh-CN.md", "CONTRIBUTING.md"].map(name => path.join(root, name)),
  ];
  const broken = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    for (const href of markdownLinkTargets(text)) {
      const { decoded, error } = decodeLinkTarget(href);
      if (error) {
        broken.push(`${path.relative(root, file)} -> ${href} (${error})`);
        continue;
      }
      const target = path.resolve(path.dirname(file), decoded);
      try { await stat(target); }
      catch { broken.push(`${path.relative(root, file)} -> ${href}`); }
    }
  }
  assert.deepEqual(broken, []);
});

test("Markdown link scanning accepts angle-bracket and reference targets and reports bad encoding", () => {
  const targets = markdownLinkTargets([
    "[plain](docs/a.md)",
    "[angle](<references/link target.md>)",
    "[titled](docs/b.md \"Title\")",
    "[external](https://example.com/x)",
    "",
    "[ref]: <references/ref target.md>",
    "[ref2]: docs/c.md",
    "[web]: https://example.com",
  ].join("\n"));
  assert.deepEqual(targets, [
    "docs/a.md",
    "references/link target.md",
    "docs/b.md",
    "references/ref target.md",
    "docs/c.md",
  ]);
  assert.deepEqual(decodeLinkTarget("bad%zz.md"), { error: "invalid percent-encoding" });
});

test("platform text exports UTF-8 and accepts only an exact description roundtrip", async () => {
  const invoke = (args, input) => spawnSync(process.execPath, ["scripts/platform-text.mjs", ...args],
    { cwd: root, input, encoding: "utf8", timeout: 10_000 });
  const brief = invoke(["brief"]);
  const detail = invoke(["detail"]);
  assert.equal(brief.status, 0, brief.stderr);
  assert.equal(detail.status, 0, detail.stderr);
  assert.ok(brief.stdout.includes("Electron"));
  assert.ok(detail.stdout.includes("纯说明 Skill"));
  assert.ok(!detail.stdout.includes("发布维护说明"));
  const images = [...detail.stdout.matchAll(/!\[[^\]]+\]\(([^)]+)\)/gu)].map(match => match[1]);
  const base = "https://raw.githubusercontent.com/longhun12346/electron-agent-debug/main/assets/platform/";
  assert.deepEqual(images, ["task-board.gif", "figma-spacing.gif", "native-trace.png"].map(name => base + name));
  const exact = invoke(["--verify"], JSON.stringify({ record: { briefDesc: brief.stdout, detailDoc: detail.stdout } }));
  assert.equal(exact.status, 0, exact.stdout);
  const wrong = invoke(["--verify"], JSON.stringify({ briefDesc: "old server description", detailDoc: detail.stdout }));
  assert.notEqual(wrong.status, 0);
  assert.equal(JSON.parse(wrong.stdout).ok, false);
  const staleImage = invoke(["--verify"], JSON.stringify({
    briefDesc: brief.stdout, detailDoc: detail.stdout.replace(images[0], "../assets/platform/task-board.gif"),
  }));
  assert.equal(staleImage.status, 1);
  assert.match(JSON.parse(staleImage.stdout).problems[0], /^detail:/u);
});

test("platform detail keeps the five workflows and practical guidance in the published text", () => {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["scripts/platform-text.mjs", "detail"],
    { cwd: root, encoding: "utf8", timeout: 10_000 });
  assert.equal(status, 0, stderr);
  const sections = stdout.split(/^## /mu);
  const cases = sections.find(section => section.startsWith("经典案例")) ?? "";
  const workflows = cases.split(/^### /mu).slice(1);
  for (const topic of [/tasks\.json/u, /Figma/u, /C\+\+/u, /白屏/u, /utilityProcess/u]) {
    assert.ok(workflows.some(workflow => topic.test(workflow)), `missing workflow: ${topic}`);
  }
  assert.ok(workflows.length >= 5);
  const report = sections.find(section => section.startsWith("验收报告")) ?? "";
  for (const term of ["PASS", "FAIL", "BLOCKED", "证据", "未覆盖"]) assert.match(report, new RegExp(term, "u"));
  for (const topic of ["依赖", "安全", "故障排除", "升级"]) {
    assert.ok(sections.some(section => section.split("\n")[0].includes(topic)), `missing section: ${topic}`);
  }
});

test("runtime CI prepares the locked Electron binary before starting the app", async () => {
  const workflow = await readFile(path.join(root, ".github/workflows/ci.yml"), "utf8");
  const fixture = workflow.indexOf("npm ci --prefix examples/vue-vite-app");
  const installer = workflow.indexOf("node examples/vue-vite-app/node_modules/electron/install.js");
  const regression = workflow.indexOf("npm run test:e2e");
  assert.ok(fixture >= 0 && installer > fixture && regression > installer,
    "npm ci alone does not prepare the locked Electron package's path.txt/binary");
});

test("installation commands name the current Skill", async () => {
  const files = [
    ...await markdown(path.join(root, "docs")),
    ...await markdown(path.join(root, "skill/electron-runtime-debug")),
    // TODO.md is an optional local note ignored by git; scan it only when present.
    ...["README.md", "README.zh-CN.md", "TODO.md", "CONTRIBUTING.md"]
      .map(name => path.join(root, name)).filter(file => existsSync(file)),
  ];
  const mismatched = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    for (const match of text.matchAll(/--skill\s+([A-Za-z0-9._-]+)/gu)) {
      if (match[1] !== "electron-runtime-debug") mismatched.push(`${path.relative(root, file)} -> ${match[0]}`);
    }
  }
  assert.deepEqual(mismatched, []);
});

test("current-facing docs do not claim a bundled MCP or removed tools", async () => {
  const files = [
    "README.md", "README.zh-CN.md", "skill/electron-runtime-debug/SKILL.md",
    "docs/platform-description.md", "docs/requirements.md", "docs/integration.md", "docs/migration-3.0.md",
    "skill/electron-runtime-debug/references/evidence.md", "skill/electron-runtime-debug/references/mcp-setup.md",
    "skill/electron-runtime-debug/references/renderer.md", "skill/electron-runtime-debug/references/node-cli.md",
    "skill/electron-runtime-debug/references/native.md", "skill/electron-runtime-debug/references/launch.md",
    "skill/electron-runtime-debug/references/troubleshooting.md", "skill/electron-runtime-debug/references/native-startup.md",
  ];
  const forbidden = ["含内置 MCP", "10 个轻量工具", "10 个 electron_* 工具", "运行时零安装"];
  const found = [];
  for (const file of files) {
    const text = await readFile(path.join(root, file), "utf8");
    for (const phrase of forbidden) if (text.includes(phrase)) found.push(`${file}: ${phrase}`);
  }
  assert.deepEqual(found, []);
});

test("current user-facing docs stay provider-version-neutral and document the DSH host", async () => {
  const files = [
    "README.md", "README.zh-CN.md", "skill/electron-runtime-debug/SKILL.md",
    "skill/electron-runtime-debug/references/mcp-setup.md", "skill/electron-runtime-debug/references/renderer.md",
    "examples/README.md", "examples/vue-vite-app/README.md", "examples/external-e2e/README.md",
    "docs/integration.md", "docs/platform-description.md", "examples/vue-vite-app/tool-fixture.mjs",
  ];
  const pinned = [];
  for (const file of files) {
    const text = await readFile(path.join(root, file), "utf8");
    if (text.includes("1.15.0")) pinned.push(file);
  }
  assert.deepEqual(pinned, [], "user-facing docs must not hard-code the provider baseline version");

  const setup = await readFile(path.join(root, "skill/electron-runtime-debug/references/mcp-setup.md"), "utf8");
  for (const required of [
    "DSH（DeepSeek Harness）",
    "cordis.patch.yml",
    "@deepseek-ai/dsh-mcp-manager/server",
    "serverName: chrome-devtools",
    "transport: stdio",
    "command: '<absolute-node-executable>'",
    "'<absolute-installed-chrome-devtools-mcp.js>'",
    "'--browserUrl'",
    "'http://127.0.0.1:<actual-renderer-port>'",
    "'--no-experimental-devtools'",
    "'--no-usage-statistics'",
    "'--no-performance-crux'",
    "CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: '1'",
    "startupTimeoutMs: 90000",
    "toolCallTimeoutMs: 60000",
    "toolLoading: on-demand",
    "load_tools",
    "ELECTRON_RUN_AS_NODE",
    "npm view chrome-devtools-mcp version",
    "dist-tags.latest",
  ]) {
    assert.ok(setup.includes(required), `mcp-setup.md is missing ${required}`);
  }
});
