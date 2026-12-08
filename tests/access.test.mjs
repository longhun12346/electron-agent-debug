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
  const pkg = { name: "chrome-devtools-mcp", version: "1.15.0",
    engines: { node: "^20.19.0 || ^22.12.0 || >=23" },
    bin: { "chrome-devtools-mcp": "out/chrome-devtools-mcp.js", "chrome-devtools": "out/chrome-devtools.js" } };
  await writeFile(path.join(provider, "package.json"), JSON.stringify(pkg));
  return { directory, provider, pkg, options: { projectRoot: project, mcpEntry: entry,
    mainUrl: "http://127.0.0.1:9000", browserUrl: "http://127.0.0.1:9001", profile: "ui" } };
}

test("known baseline Node range is checked without claiming generic range support", () => {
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
  assert.equal(ui.providerBaseline.matches, true);
  assert.equal(ui.nodeRequirement.checkPerformed, true);
  assert.equal(ui.nodeRequirement.matches, true);
  assert.equal(ui.mcpEntryRole.matches, true);
  assert.deepEqual(ui.warnings, []);
  const diagnostic = await checkAccess({ ...options, profile: "diagnostic" });
  assert.equal(diagnostic.status, "STATIC_CHECKS_PASS");
  assert.equal(diagnostic.rendererConfigPreview.args.includes("--no-javascript-evaluation"), false);
  assert.deepEqual(await readFile(path.join(provider, "package.json")), original);
});

test("preflight rejects a declared CLI entry, reused endpoint and unknown profile", async t => {
  const { options, provider } = await fixture(t);
  const wrongEntry = path.join(provider, "out", "chrome-devtools.js");
  await writeFile(wrongEntry, "");
  for (const change of [{ mcpEntry: wrongEntry }, { browserUrl: options.mainUrl }, { profile: "unknown" }]) {
    assert.equal((await checkAccess({ ...options, ...change })).status, "STATIC_CHECKS_FAIL");
  }
});

test("other provider versions are not rejected or given an unverified baseline configuration", async t => {
  const { options, provider, pkg } = await fixture(t);
  for (const version of ["1.14.0", "1.16.0", "2.0.0"]) {
    await writeFile(path.join(provider, "package.json"), JSON.stringify({ ...pkg, version }));
    const report = await checkAccess(options);
    assert.equal(report.status, "STATIC_CHECKS_PASS");
    assert.equal(report.declared.provider.version, version);
    assert.equal(report.providerBaseline.matches, false);
    assert.equal(report.rendererConfigPreview, undefined);
    assert.equal(report.liveVerification, "NOT_PERFORMED");
    assert.equal(report.nodeRequirement.checkPerformed, true);
    assert.ok(report.warnings.length > 0);
  }
});

test("changed or absent Node ranges require review instead of inheriting baseline requirements", async t => {
  const { options, provider, pkg } = await fixture(t);
  const missing = { ...pkg, version: "1.16.0" };
  delete missing.engines;
  for (const metadata of [
    { ...pkg, version: "1.16.0", engines: { node: ">=24.0.0" } },
    { ...pkg, engines: { node: ">=24.0.0" } },
    missing,
  ]) {
    await writeFile(path.join(provider, "package.json"), JSON.stringify(metadata));
    const report = await checkAccess(options);
    assert.equal(report.status, "STATIC_CHECKS_PASS");
    assert.equal(report.providerBaseline.matches, false);
    assert.equal(report.nodeRequirement.checkPerformed, false);
    assert.equal(report.nodeRequirement.matches, null);
    assert.equal(report.rendererConfigPreview, undefined);
    assert.ok(report.warnings.length > 0);
  }
});

test("MCP entry identity follows the package bin mapping rather than a fixed filename", async t => {
  const { options, provider, pkg } = await fixture(t);
  const entry = path.join(provider, "out", "provider-v2.js");
  await writeFile(entry, 'throw new Error("Preflight must not execute the provider");\n');
  await writeFile(path.join(provider, "package.json"), JSON.stringify({
    ...pkg, version: "2.0.0", bin: { "chrome-devtools-mcp": "out/provider-v2.js" },
  }));
  const report = await checkAccess({ ...options, mcpEntry: entry });
  assert.equal(report.status, "STATIC_CHECKS_PASS");
  assert.equal(report.mcpEntryRole.matches, true);
  assert.equal(report.rendererConfigPreview, undefined);
  await writeFile(path.join(provider, "package.json"), JSON.stringify({ ...pkg, bin: "out/chrome-devtools-mcp.js" }));
  assert.equal((await checkAccess(options)).mcpEntryRole.matches, true);
});

test("an absent bin mapping does not claim entry verification or produce a configuration", async t => {
  const { options, provider, pkg } = await fixture(t);
  delete pkg.bin;
  await writeFile(path.join(provider, "package.json"), JSON.stringify(pkg));
  const report = await checkAccess(options);
  assert.equal(report.status, "STATIC_CHECKS_PASS");
  assert.equal(report.mcpEntryRole.checkPerformed, false);
  assert.equal(report.mcpEntryRole.matches, null);
  assert.equal(report.rendererConfigPreview, undefined);
  assert.ok(report.warnings.length > 0);
});

test("a missing declared MCP entry cannot borrow matching metadata from an outer package", async t => {
  const { directory, options, provider, pkg } = await fixture(t);
  await writeFile(path.join(provider, "package.json"), JSON.stringify({
    ...pkg, bin: { "chrome-devtools-mcp": "out/missing.js" },
  }));
  await writeFile(path.join(directory, "package.json"), JSON.stringify({
    ...pkg, bin: { "chrome-devtools-mcp": "provider with spaces/out/chrome-devtools-mcp.js" },
  }));
  const report = await checkAccess(options);
  assert.equal(report.status, "STATIC_CHECKS_FAIL");
  assert.equal(report.checks.find(check => check.id === "provider-version").passed, false);
  assert.equal(report.rendererConfigPreview, undefined);
});

test("malformed provider metadata and escaping bin paths fail without echoing private values", async t => {
  const { directory, options, provider, pkg } = await fixture(t);
  // An existing outside file must be rejected as metadata, not just fail a missing-file lookup.
  await writeFile(path.join(directory, "private-input-marker.js"), "not a provider entry");
  for (const change of [
    { version: "private-input-marker" },
    { version: undefined },
    { engines: { node: {} } },
    { bin: { "chrome-devtools-mcp": "../private-input-marker.js" } },
  ]) {
    await writeFile(path.join(provider, "package.json"), JSON.stringify({ ...pkg, ...change }));
    const report = await checkAccess(options);
    assert.equal(report.status, "STATIC_CHECKS_FAIL");
    assert.equal(report.checks.find(check => check.id === "provider-version").passed, false);
    assert.equal(report.rendererConfigPreview, undefined);
    assert.equal(JSON.stringify(report).includes("private-input-marker"), false);
  }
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

test("preflight CLI accepts a non-baseline version but does not imply runtime or template compatibility", async t => {
  const { options, provider, pkg } = await fixture(t);
  await writeFile(path.join(provider, "package.json"), JSON.stringify({ ...pkg, version: "1.16.0" }));
  const result = spawnSync(process.execPath, ["scripts/check-access.mjs",
    "--project-root", options.projectRoot, "--mcp-entry", options.mcpEntry,
    "--main-url", options.mainUrl, "--browser-url", options.browserUrl, "--profile", "ui"],
  { encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "STATIC_CHECKS_PASS");
  assert.equal(report.providerBaseline.matches, false);
  assert.equal(report.rendererConfigPreview, undefined);
  assert.equal(report.liveVerification, "NOT_PERFORMED");
  assert.ok(report.warnings.length > 0);
});

test("failed preflight does not echo unrelated text from a missing input path", async t => {
  const { options } = await fixture(t);
  const result = await checkAccess({ ...options, mcpEntry: path.join(options.projectRoot, "private-input-marker", "chrome-devtools-mcp.js") });
  assert.equal(result.status, "STATIC_CHECKS_FAIL");
  assert.equal(JSON.stringify(result).includes("private-input-marker"), false);
});
