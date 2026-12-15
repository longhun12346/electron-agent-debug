import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { markdownReport, summarizeEvidence } from "../scripts/summarize-evidence.mjs";

function sample() {
  return {
    schemaVersion: 1, operationId: "add-task-a", expected: "Add once and find the exact task",
    targets: [{ id: "main-a", role: "main", generation: "run-a", pid: 101 },
      { id: "renderer-a", role: "renderer", generation: "run-a", pageId: 1 }],
    entries: [
      { id: "main-pid", source: "node-cli", targetId: "main-a", generation: "run-a",
        sessionId: "terminal-a", nativeRef: "terminal-a:pid-result", summary: "Actual main PID 101" },
      { id: "ui-input", source: "chrome-devtools-mcp", targetId: "renderer-a", generation: "run-a",
        callId: "call-a", nativeRef: "call-a", summary: "Real input of task-a" },
      { id: "stored-task", source: "storage", targetId: "main-a", generation: "run-a",
        nativeRef: "saved-data:task-a", summary: "Exactly one task-a in independent storage" },
    ],
    correlations: [{ from: "ui-input", to: "stored-task", basis: "unique-input", value: "task-a" }],
    reportedOutcome: { app: "PASS", skill: "PASS" }, limitations: ["Native references require independent review"],
  };
}

test("offline report separates structural validation from declared runtime outcomes", () => {
  const failed = sample();
  failed.operationId = "diagnose-fault-b";
  failed.reportedOutcome.app = "FAIL";
  const report = summarizeEvidence([sample(), failed]);
  assert.equal(report.structureValidation, "PASS");
  assert.equal(report.verification, "NOT_PERFORMED");
  assert.equal(report.reportedCounts.app.PASS, 1);
  assert.equal(report.reportedCounts.app.FAIL, 1);
  assert.equal(report.reportedCounts.skill.PASS, 2);
  assert.ok(!Object.hasOwn(report, "verifiedCounts"));
  assert.ok(markdownReport(report).includes("Skill reported"));
});

for (const [name, change, reason] of [
  ["stale generation", r => { r.entries[0].generation = "old-run"; }, /same declared generation/u],
  ["foreign target", r => { r.entries[0].targetId = "other-main"; }, /same declared generation/u],
  ["missing CLI session", r => { delete r.entries[0].sessionId; }, /terminal session/u],
  ["wrong MCP target", r => { r.entries[1].targetId = "main-a"; }, /MCP evidence/u],
  ["duplicate evidence ID", r => { r.entries[1].id = r.entries[0].id; }, /unique/u],
  ["unresolved correlation", r => { r.correlations[0].to = "missing"; }, /references/u],
  ["timestamp-only causality", r => { r.correlations[0].basis = "timestamp"; }, /not timestamp/u],
  ["single merged verdict", r => { r.reportedOutcome = { result: "PASS" }; }, /separately/u],
  ["duplicate target ID", r => { r.targets[1].id = r.targets[0].id; }, /Target IDs/u],
  ["invalid renderer PID", r => { r.targets[1].pid = "claimed-pid"; }, /supplied PID/u],
  ["observation without timezone", r => { r.entries[0].observedAt = "2026-01-01T00:00:00"; }, /timezone/u],
]) {
  test(`offline report rejects ${name}`, () => {
    const record = sample();
    change(record);
    assert.throws(() => summarizeEvidence([record]), reason);
  });
}

test("PASS/FAIL claims without evidence entries are rejected", () => {
  for (const outcome of ["PASS", "FAIL"]) {
    const record = sample();
    record.entries = [];
    record.correlations = [];
    record.reportedOutcome = { app: outcome, skill: "PASS" };
    assert.throws(() => summarizeEvidence([record]), /require at least one evidence entry/u);
  }
  const blocked = sample();
  blocked.entries = [];
  blocked.correlations = [];
  blocked.reportedOutcome = { app: "BLOCKED", skill: "NOT_RUN" };
  assert.equal(summarizeEvidence([blocked]).reportedCounts.app.BLOCKED, 1);
});

test("mixed target generations need a limitation, not just per-entry generation matching", () => {
  const record = sample();
  record.targets[1].generation = "run-b";
  record.entries[1].generation = "run-b";
  record.limitations = [];
  assert.throws(() => summarizeEvidence([record]), /Mixed target generations/u);
  record.limitations = ["Native references require independent review"];
  assert.throws(() => summarizeEvidence([record]), /Mixed target generations/u);
  record.limitations = ["Renderer was restarted between run-a and run-b"];
  const report = summarizeEvidence([record]);
  assert.equal(report.structureValidation, "PASS");
  assert.equal(report.operations[0].entries[1].generation, "run-b");
});

test("duplicate operation IDs cannot overwrite another source and extra fields are not copied", () => {
  assert.throws(() => summarizeEvidence([sample(), sample()]), /unique across input files/u);
  const record = sample();
  record.targets[0].unrelated = "private-extra";
  record.entries[0].unrelated = "private-extra";
  const report = summarizeEvidence([record]);
  assert.equal(JSON.stringify(report).includes("private-extra"), false);
});

test("a blocked setup can be recorded without inventing PID or page identity", () => {
  const record = sample();
  record.targets = []; record.entries = []; record.correlations = [];
  record.reportedOutcome = { app: "NOT_RUN", skill: "BLOCKED" };
  const report = summarizeEvidence([record]);
  assert.equal(report.reportedCounts.skill.BLOCKED, 1);
  record.reportedOutcome.skill = "PASS";
  assert.throws(() => summarizeEvidence([record]), /Unknown targets/u);
});

test("blocked or not-run operations without targets still require a limitation", () => {
  for (const outcome of [{ app: "BLOCKED", skill: "NOT_RUN" }, { app: "NOT_RUN", skill: "BLOCKED" }]) {
    const record = sample();
    record.targets = []; record.entries = []; record.correlations = [];
    record.reportedOutcome = outcome;
    record.limitations = [];
    assert.throws(() => summarizeEvidence([record]), /limitations/u);
    record.limitations = ["Runtime identity could not be obtained"];
    assert.equal(summarizeEvidence([record]).structureValidation, "PASS");
  }
});

test("blocked outcomes with targets still require a limitation", () => {
  const record = sample();
  record.reportedOutcome = { app: "BLOCKED", skill: "PASS" };
  record.limitations = [];
  assert.throws(() => summarizeEvidence([record]), /limitations/u);
});

test("Markdown reports keep supplied references and summaries as literal data", () => {
  const record = sample();
  record.entries[0].summary = "![private](https://invalid.example) | <script>";
  const report = markdownReport(summarizeEvidence([record]));
  assert.equal(report.includes("![private]("), false);
  assert.ok(report.includes("\\!\\[private\\]"));
  assert.ok(report.includes("\\| &lt;script&gt;"));
});

test("skipped and not-run outcomes remain separate and require a skip condition", () => {
  const record = sample();
  record.reportedOutcome = { app: "SKIPPED", skill: "NOT_RUN" };
  record.limitations = ["Business writes were not authorized"];
  const report = summarizeEvidence([record]);
  assert.equal(report.reportedCounts.app.SKIPPED, 1);
  assert.equal(report.reportedCounts.app.NOT_RUN, 0);
  assert.equal(report.reportedCounts.skill.NOT_RUN, 1);
  record.limitations = [];
  assert.throws(() => summarizeEvidence([record]), /Skipped operations/u);
});

test("native renderer evidence uses a PID without inventing a page, while MCP requires a pageId", () => {
  const record = sample();
  record.targets = [{ id: "renderer-a", role: "renderer", generation: "run-a", pid: 202 }];
  record.entries = [{ id: "native-frame", source: "native-debugger", targetId: "renderer-a",
    generation: "run-a", nativeRef: "debugger:thread-a", summary: "Native frame recorded for PID 202" }];
  record.correlations = [];
  const report = summarizeEvidence([record]);
  assert.equal(report.operations[0].targets[0].pid, 202);
  assert.equal(report.operations[0].targets[0].pageId, undefined);
  record.entries[0].source = "chrome-devtools-mcp";
  record.entries[0].callId = "call-a";
  assert.throws(() => summarizeEvidence([record]), /MCP evidence/u);
});

test("offline CLI reads records only, not referenced logs, and emits JSON and Markdown", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "electron-evidence-test-"));
  t.after(async () => {
    const actual = await realpath(directory);
    assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
    assert.ok(path.basename(actual).startsWith("electron-evidence-test-"));
    await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const record = sample();
  const native = path.join(directory, "native.log");
  await writeFile(native, "unrelated private raw log");
  record.entries[0].nativeRef = native;
  const input = path.join(directory, "record.json");
  await writeFile(input, JSON.stringify(record));
  for (const format of ["json", "markdown"]) {
    const result = spawnSync(process.execPath, ["scripts/summarize-evidence.mjs", "--format", format, input],
      { encoding: "utf8", timeout: 5000 });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.stdout.includes("unrelated private raw log"));
    if (format === "json") assert.equal(JSON.parse(result.stdout).verification, "NOT_PERFORMED");
    else assert.ok(result.stdout.includes("runtime verification NOT PERFORMED"));
  }
  assert.equal(await readFile(native, "utf8"), "unrelated private raw log");
  await writeFile(input, '{"private-token":invalid}');
  const invalid = spawnSync(process.execPath, ["scripts/summarize-evidence.mjs", input], { encoding: "utf8", timeout: 5000 });
  assert.notEqual(invalid.status, 0);
  assert.ok(!invalid.stderr.includes("private-token"));
  await writeFile(input, " ".repeat(1_000_001));
  const oversized = spawnSync(process.execPath, ["scripts/summarize-evidence.mjs", input], { encoding: "utf8", timeout: 5000 });
  assert.notEqual(oversized.status, 0);
  assert.ok(oversized.stderr.includes("offline input limit"));
});

test("offline CLI runs through a symlinked scripts directory", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "electron-evidence-link-"));
  t.after(async () => {
    const actual = await realpath(directory);
    assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
    assert.ok(path.basename(actual).startsWith("electron-evidence-link-"));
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
  const input = path.join(directory, "record.json");
  await writeFile(input, JSON.stringify(sample()));
  const result = spawnSync(process.execPath, [path.join(link, "summarize-evidence.mjs"), input],
    { encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  assert.notEqual(result.stdout.trim(), "");
  assert.equal(JSON.parse(result.stdout).verification, "NOT_PERFORMED");
});
