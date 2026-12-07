import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { checkAccess, localEndpoint, supportedNode } from "../scripts/check-access.mjs";

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "electron-access-test-"));
  t.after(async () => {
    const actual = await realpath(directory);
    assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
    assert.ok(path.basename(actual).startsWith("electron-access-test-"));
    await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const provider = path.join(directory, "provider with spaces");
  await mkdir(path.join(provider, "out"), { recursive: true });
  const project = path.join(directory, "project with spaces");
  await mkdir(project);
  const entry = path.join(provider, "out", "chrome-devtools-mcp.js");
  // It would fail immediately if the checker attempted to execute or import it.
  await writeFile(entry, 'throw new Error("Preflight must not execute the provider");\n');
  const pkg = { name: "chrome-devtools-mcp", version: "1.15.0", engines: { node: "^20.19.0 || ^22.12.0 || >=23" } };
  await writeFile(path.join(provider, "package.json"), JSON.stringify(pkg));
  return { directory, provider, pkg, options: { projectRoot: project, mcpEntry: entry,
    mainUrl: "http://127.0.0.1:9000", browserUrl: "http://127.0.0.1:9001", profile: "ui" } };
}

test("fixed provider Node range is checked without assuming all Node majors work", () => {
  for (const version of ["20.19.0", "22.12.0", "23.0.0", "26.0.0"]) assert.equal(supportedNode(version), true);
  for (const version of ["18.20.0", "20.18.0", "21.7.0", "22.11.0", "24.0.0-nightly", "invalid"]) assert.equal(supportedNode(version), false);
});

test("endpoint preflight accepts loopback IPs and rejects credentials without echoing them", () => {
  assert.equal(localEndpoint("http://127.0.0.1:9000"), "http://127.0.0.1:9000/");
  assert.equal(localEndpoint("http://[::1]:9000"), "http://[::1]:9000/");
  for (const value of ["http://remote.example:9000", "http://localhost:9000", "ws://127.0.0.1:9000",
    "http://127.0.0.1:9000/json/list", "http://127.0.0.1:9000/?token=private", "http://user:private@127.0.0.1:9000"]) {
    assert.throws(() => localEndpoint(value), error => !error.message.includes("private"));
  }
});

test("preflight is static, preserves files and only prints the requested profile", async t => {
  const { options, provider } = await fixture(t);
  const original = await readFile(path.join(provider, "package.json"));
  const ui = await checkAccess(options);
  assert.equal(ui.status, "STATIC_CHECKS_PASS");
  assert.equal(ui.liveVerification, "NOT_PERFORMED");
  assert.ok(ui.rendererConfigPreview.args.includes("--no-javascript-evaluation"));
  assert.ok(ui.rendererConfigPreview.args.includes("--no-experimental-devtools"));
  assert.equal(ui.declared.provider.version, "1.15.0");
  const diagnostic = await checkAccess({ ...options, profile: "diagnostic" });
  assert.equal(diagnostic.status, "STATIC_CHECKS_PASS");
  assert.equal(diagnostic.rendererConfigPreview.args.includes("--no-javascript-evaluation"), false);
  assert.deepEqual(await readFile(path.join(provider, "package.json")), original);
});

test("preflight rejects a wrong entry, reused endpoint, version mismatch and unknown profile", async t => {
  const { options, provider, pkg } = await fixture(t);
  const wrongEntry = path.join(provider, "out", "chrome-devtools.js");
  await writeFile(wrongEntry, "");
  for (const change of [{ mcpEntry: wrongEntry }, { browserUrl: options.mainUrl }, { profile: "unknown" }]) {
    assert.equal((await checkAccess({ ...options, ...change })).status, "STATIC_CHECKS_FAIL");
  }
  await writeFile(path.join(provider, "package.json"), JSON.stringify({ ...pkg, version: "1.14.0" }));
  const mismatch = await checkAccess(options);
  assert.equal(mismatch.status, "STATIC_CHECKS_FAIL");
  assert.equal(mismatch.rendererConfigPreview, undefined);
});

test("preflight CLI does not print a configuration preview when required arguments are absent", () => {
  const result = spawnSync(process.execPath, ["scripts/check-access.mjs", "--browser-url", "http://127.0.0.1:9001"],
    { encoding: "utf8", timeout: 5000 });
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, "");
  assert.ok(!result.stderr.includes("rendererConfigPreview"));
});

test("preflight CLI accepts explicit paths with spaces without running the provider", async t => {
  const { options } = await fixture(t);
  const result = spawnSync(process.execPath, ["scripts/check-access.mjs",
    "--project-root", options.projectRoot, "--mcp-entry", options.mcpEntry,
    "--main-url", options.mainUrl, "--browser-url", options.browserUrl, "--profile", "ui"],
  { encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "STATIC_CHECKS_PASS");
  assert.equal(report.liveVerification, "NOT_PERFORMED");
  assert.ok(report.rendererConfigPreview.args.includes("--no-javascript-evaluation"));
});

test("failed preflight does not echo unrelated text from a missing input path", async t => {
  const { options } = await fixture(t);
  const result = await checkAccess({ ...options, mcpEntry: path.join(options.projectRoot, "private-input-marker", "chrome-devtools-mcp.js") });
  assert.equal(result.status, "STATIC_CHECKS_FAIL");
  assert.equal(JSON.stringify(result).includes("private-input-marker"), false);
});
