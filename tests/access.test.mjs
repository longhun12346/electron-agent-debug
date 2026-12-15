import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { checkAccess, localEndpoint, nodeSatisfiesRange } from "../scripts/check-access.mjs";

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
  const pkg = { name: "chrome-devtools-mcp", version: "1.16.0",
    engines: { node: "^20.19.0 || ^22.12.0 || >=23" },
    bin: { "chrome-devtools-mcp": "out/chrome-devtools-mcp.js", "chrome-devtools": "out/chrome-devtools.js" } };
  await writeFile(path.join(provider, "package.json"), JSON.stringify(pkg));
  return { directory, provider, pkg, options: { projectRoot: project, mcpEntry: entry,
    mainUrl: "http://127.0.0.1:9000", browserUrl: "http://127.0.0.1:9001", profile: "ui" } };
}

test("declared Node engine ranges are evaluated with a bundled semver subset", () => {
  const range = "^20.19.0 || ^22.12.0 || >=23";
  for (const version of ["20.19.0", "22.12.0", "23.0.0", "24.21.0", "26.0.0"]) {
    assert.equal(nodeSatisfiesRange(version, range), true, version);
  }
  for (const version of ["18.20.0", "20.18.9", "21.7.0", "22.11.0", "24.0.0-nightly"]) {
    assert.equal(nodeSatisfiesRange(version, range), false, version);
  }
  for (const version of ["invalid", "", "24", "24.0.0.0", "v24.x"]) {
    assert.equal(nodeSatisfiesRange(version, range), null, version);
  }
  assert.equal(nodeSatisfiesRange("24.0.0-beta+build", range), false);
  assert.equal(nodeSatisfiesRange("24.0.0-beta+build", "*"), false);
  assert.equal(nodeSatisfiesRange("24.0.0+build", "*"), true);
});

test("semver subset handles OR branches, AND ranges, caret, tilde, comparators and wildcards", () => {
  const examples = [
    ["20.19.5", ">=20.19.0 <21", true],
    ["21.0.0", ">=20.19.0 <21", false],
    ["20.18.0", ">=20.19.0 <21", false],
    ["22.12.0", "22.12.x", true],
    ["22.13.0", "22.12.x", false],
    ["20.19.5", "20.x", true],
    ["21.0.0", "20.x", false],
    ["20.0.0", "20", true],
    ["20.99.0", "20", true],
    ["21.0.0", "20", false],
    ["1.9.9", "^1.2.3", true],
    ["2.0.0", "^1.2.3", false],
    ["0.2.9", "^0.2.3", true],
    ["0.3.0", "^0.2.3", false],
    ["0.0.3", "^0.0.3", true],
    ["0.0.4", "^0.0.3", false],
    ["0.0.9", "^0.0", true],
    ["0.1.0", "^0.0", false],
    ["0.9.0", "^0", true],
    ["1.0.0", "^0", false],
    ["1.2.9", "~1.2.3", true],
    ["1.3.0", "~1.2.3", false],
    ["1.2.9", "~1.2", true],
    ["1.3.0", "~1.2", false],
    ["1.9.0", "~1", true],
    ["2.0.0", "~1", false],
    ["1.3.0", ">1.2", true],
    ["1.2.9", ">1.2", false],
    ["1.2.0", ">=1.2", true],
    ["1.1.9", ">=1.2", false],
    ["1.2.9", "<=1.2", true],
    ["1.3.0", "<=1.2", false],
    ["1.2.3", "=1.2.3", true],
    ["1.2.4", "=1.2.3", false],
    ["1.2.3", "1.2.3", true],
    ["1.2.3", ">= 1.2.3", true],
    ["1.2.3", "*", true],
    ["1.2.3", "x", true],
    ["1.2.3", ">2", false],
    ["1.2.3", "<2", true],
    ["1.2.3", ">=1.2.3 || >=2", true],
    ["1.2.3", "^1.2.3 || ~2.0.0", true],
    ["1.2.3", ">=1.2.3 <2.0.0 || >=3", true],
  ];
  for (const [version, range, expected] of examples) {
    assert.equal(nodeSatisfiesRange(version, range), expected, `${version} vs ${range}`);
  }
});

test("missing, malformed or unsupported ranges are reported as unchecked instead of guessed", () => {
  for (const range of [undefined, null, "", "   ", "not-a-range", "latest", "^20.19.0 ||", "|| >=20",
    ">=20 && <25", "1.2.3 - 2.3.4", "~>", ">=1.x.3", ">=1.2.3.4", ">=01.2.3", ">=1.2.3-", "!=1.2.3"]) {
    assert.equal(nodeSatisfiesRange("24.21.0", range), null, String(range));
  }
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
  assert.equal(ui.declared.provider.version, "1.16.0");
  assert.equal("providerBaseline" in ui, false);
  assert.equal(ui.nodeRequirement.range, "^20.19.0 || ^22.12.0 || >=23");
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

test("any valid provider version passes static checks without a baseline warning or fixed version", async t => {
  const { options, provider, pkg } = await fixture(t);
  for (const version of ["1.14.0", "1.15.0", "1.16.0", "2.0.0", "7.3.1-beta.1"]) {
    await writeFile(path.join(provider, "package.json"), JSON.stringify({ ...pkg, version }));
    const report = await checkAccess(options);
    assert.equal(report.status, "STATIC_CHECKS_PASS");
    assert.equal(report.declared.provider.version, version);
    assert.equal("providerBaseline" in report, false);
    assert.equal(report.rendererConfigPreview !== undefined, true, version);
    assert.equal(report.liveVerification, "NOT_PERFORMED");
    assert.equal(report.nodeRequirement.checkPerformed, true);
    assert.equal(report.nodeRequirement.matches, true);
    assert.deepEqual(report.warnings, []);
    assert.ok(!JSON.stringify(report).toLowerCase().includes("baseline"));
  }
});

test("unsatisfied Node ranges fail the node-version check instead of inheriting baseline requirements", async t => {
  const { options, provider, pkg } = await fixture(t);
  await writeFile(path.join(provider, "package.json"), JSON.stringify({
    ...pkg, engines: { node: "^1.0.0" },
  }));
  const report = await checkAccess(options);
  assert.equal(report.status, "STATIC_CHECKS_FAIL");
  assert.deepEqual(report.nodeRequirement, { range: "^1.0.0", checkPerformed: true, matches: false });
  assert.equal(report.checks.find(check => check.id === "node-version").passed, false);
  assert.equal(report.rendererConfigPreview, undefined);
  assert.deepEqual(report.warnings, []);
});

test("satisfied changed Node ranges allow the preview without a fixed version", async t => {
  const { options, provider, pkg } = await fixture(t);
  await writeFile(path.join(provider, "package.json"), JSON.stringify({
    ...pkg, version: "3.4.5", engines: { node: ">=1.0.0" },
  }));
  const report = await checkAccess(options);
  assert.equal(report.status, "STATIC_CHECKS_PASS");
  assert.deepEqual(report.nodeRequirement, { range: ">=1.0.0", checkPerformed: true, matches: true });
  assert.equal(report.checks.find(check => check.id === "node-version").passed, true);
  assert.ok(report.rendererConfigPreview);
  assert.deepEqual(report.warnings, []);
});

test("missing or malformed Node ranges remain unchecked with a warning and no preview", async t => {
  const { options, provider, pkg } = await fixture(t);
  const missing = { ...pkg };
  delete missing.engines;
  for (const [metadata, expectedRange] of [
    [{ ...pkg, engines: {} }, null],
    [missing, null],
    [{ ...pkg, engines: { node: "not-a-range" } }, "not-a-range"],
    [{ ...pkg, engines: { node: "^20.19.0 ||" } }, "^20.19.0 ||"],
  ]) {
    await writeFile(path.join(provider, "package.json"), JSON.stringify(metadata));
    const report = await checkAccess(options);
    assert.equal(report.status, "STATIC_CHECKS_PASS");
    assert.deepEqual(report.nodeRequirement, { range: expectedRange, checkPerformed: false, matches: null });
    assert.equal(report.checks.some(check => check.id === "node-version"), false);
    assert.equal(report.rendererConfigPreview, undefined);
    assert.equal(report.warnings.length, 1);
    assert.match(report.warnings[0], /Node compatibility was not evaluated/u);
    assert.ok(!report.warnings[0].toLowerCase().includes("baseline"));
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
  assert.equal(report.mcpEntryRole.checkPerformed, true);
  assert.equal(report.mcpEntryRole.matches, true);
  assert.ok(report.rendererConfigPreview);
  assert.deepEqual(report.warnings, []);
  await writeFile(path.join(provider, "package.json"), JSON.stringify({ ...pkg, bin: "out/chrome-devtools-mcp.js" }));
  const stringBin = await checkAccess(options);
  assert.equal(stringBin.mcpEntryRole.matches, true);
  assert.ok(stringBin.rendererConfigPreview);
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

test("preflight CLI accepts another provider version without a baseline warning", async t => {
  const { options, provider, pkg } = await fixture(t);
  await writeFile(path.join(provider, "package.json"), JSON.stringify({ ...pkg, version: "1.16.0" }));
  const result = spawnSync(process.execPath, ["scripts/check-access.mjs",
    "--project-root", options.projectRoot, "--mcp-entry", options.mcpEntry,
    "--main-url", options.mainUrl, "--browser-url", options.browserUrl, "--profile", "ui"],
  { encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "STATIC_CHECKS_PASS");
  assert.equal("providerBaseline" in report, false);
  assert.ok(report.rendererConfigPreview);
  assert.equal(report.liveVerification, "NOT_PERFORMED");
  assert.deepEqual(report.warnings, []);
  assert.ok(!JSON.stringify(report).toLowerCase().includes("baseline"));
});

test("failed preflight does not echo unrelated text from a missing input path", async t => {
  const { options } = await fixture(t);
  const result = await checkAccess({ ...options, mcpEntry: path.join(options.projectRoot, "private-input-marker", "chrome-devtools-mcp.js") });
  assert.equal(result.status, "STATIC_CHECKS_FAIL");
  assert.equal(JSON.stringify(result).includes("private-input-marker"), false);
});

test("preflight CLI runs through a symlinked scripts directory and rejects missing arguments", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "electron-access-link-"));
  t.after(async () => {
    const actual = await realpath(directory);
    assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
    assert.ok(path.basename(actual).startsWith("electron-access-link-"));
    await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const link = path.join(directory, "scripts-link");
  try {
    await symlink(fileURLToPath(new URL("../scripts", import.meta.url)), link,
      process.platform === "win32" ? "junction" : "dir");
  } catch {
    t.skip("directory symlinks are not available in this environment");
    return;
  }
  const result = spawnSync(process.execPath, [path.join(link, "check-access.mjs")],
    { encoding: "utf8", timeout: 5000 });
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, "");
  assert.ok(result.stderr.includes("required"));
});
