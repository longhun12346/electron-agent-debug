// Offline, declared-evidence report. Never executes tools or reads referenced artifacts.
import { readFile, stat } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const sources = new Set(["node-cli", "chrome-devtools-mcp", "app-log", "storage", "native-debugger"]);
const outcomes = new Set(["PASS", "FAIL", "BLOCKED", "SKIPPED", "NOT_RUN"]);
const object = value => value && typeof value === "object" && !Array.isArray(value);
function requireValue(condition, message) { if (!condition) throw new Error(message); }
function text(value) { return typeof value === "string" && value.trim().length > 0; }

export function validateEvidence(record) {
  requireValue(object(record) && record.schemaVersion === 1, "Evidence schemaVersion must be 1");
  requireValue(text(record.operationId) && text(record.expected), "Operation ID and expected behavior are required");
  requireValue(object(record.reportedOutcome) && outcomes.has(record.reportedOutcome.app) &&
    outcomes.has(record.reportedOutcome.skill), "App and Skill outcomes must be reported separately");
  requireValue(Array.isArray(record.limitations) && record.limitations.every(text), "Limitations must be an array of non-empty strings");
  const unresolvedOutcomes = ["BLOCKED", "SKIPPED", "NOT_RUN"];
  const outcomeIncomplete = unresolvedOutcomes.includes(record.reportedOutcome.app) ||
    unresolvedOutcomes.includes(record.reportedOutcome.skill);
  if (record.reportedOutcome.app === "SKIPPED" || record.reportedOutcome.skill === "SKIPPED") {
    requireValue(record.limitations.length > 0, "Skipped operations must explain their condition in limitations");
  } else if (outcomeIncomplete) {
    requireValue(record.limitations.length > 0,
      "Blocked or not-run outcomes must explain the missing information in limitations");
  }
  requireValue(Array.isArray(record.targets), "Targets must be an array; never invent unknown runtime identities");
  if (record.targets.length === 0) requireValue(
    ["BLOCKED", "SKIPPED", "NOT_RUN"].includes(record.reportedOutcome.app) &&
    ["BLOCKED", "SKIPPED", "NOT_RUN"].includes(record.reportedOutcome.skill) &&
    Array.isArray(record.entries) && record.entries.length === 0,
  "Unknown targets may only report blocked, skipped or not-run operations without target evidence");
  const targets = new Map();
  for (const target of record.targets) {
    requireValue(object(target) && text(target.id) && !targets.has(target.id), "Target IDs must be present and unique");
    requireValue(["main", "utility", "renderer"].includes(target.role) && text(target.generation), "Target role and generation are required");
    const hasPid = Number.isInteger(target.pid) && target.pid > 0;
    const hasPage = Number.isInteger(target.pageId) && target.pageId > 0;
    requireValue(target.role === "renderer" ? hasPid || hasPage : hasPid,
      "Node targets need a PID; renderer targets need a known PID or pageId");
    if (target.pid !== undefined) requireValue(Number.isInteger(target.pid) && target.pid > 0, "A supplied PID must be a positive integer");
    if (target.pageId !== undefined) requireValue(Number.isInteger(target.pageId) && target.pageId > 0, "A supplied pageId must be a positive integer");
    targets.set(target.id, target);
  }
  requireValue(Array.isArray(record.entries), "Evidence entries must be an array");
  const entries = new Map();
  for (const entry of record.entries) {
    requireValue(object(entry) && text(entry.id) && !entries.has(entry.id), "Evidence IDs must be present and unique");
    requireValue(sources.has(entry.source) && text(entry.nativeRef) && text(entry.summary), "Source, native reference and sanitized summary are required");
    const target = targets.get(entry.targetId);
    requireValue(target && entry.generation === target.generation, "Evidence must reference a target in the same declared generation");
    if (entry.source === "node-cli") requireValue(target.role !== "renderer" && text(entry.sessionId), "Node CLI evidence needs a Node target and terminal session");
    if (entry.source === "chrome-devtools-mcp") requireValue(target.role === "renderer" &&
      Number.isInteger(target.pageId) && target.pageId > 0 && text(entry.callId),
    "MCP evidence needs a renderer pageId and native call ID");
    if (entry.source === "native-debugger") requireValue(Number.isInteger(target.pid) && target.pid > 0, "Native debugger evidence needs an actual process PID");
    if (entry.observedAt !== undefined) requireValue(typeof entry.observedAt === "string" &&
      /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/u.test(entry.observedAt) &&
      Number.isFinite(Date.parse(entry.observedAt)), "Observation time must be an ISO date with timezone, or omitted");
    entries.set(entry.id, entry);
  }
  const claimsOutcome = ["PASS", "FAIL"].includes(record.reportedOutcome.app) ||
    ["PASS", "FAIL"].includes(record.reportedOutcome.skill);
  requireValue(!claimsOutcome || record.entries.length > 0,
    "PASS or FAIL outcomes require at least one evidence entry; use BLOCKED, SKIPPED or NOT_RUN when no evidence exists");
  requireValue(Array.isArray(record.correlations), "Correlations must be an array");
  for (const link of record.correlations) {
    requireValue(object(link) && entries.has(link.from) && entries.has(link.to) && link.from !== link.to, "Correlation references must resolve to distinct evidence entries");
    requireValue(["business-id", "unique-input"].includes(link.basis) && text(link.value), "Correlation needs a business ID or unique input, not timestamp proximity");
  }
  const generations = [...new Set(record.targets.map(target => target.generation))];
  if (generations.length > 1) {
    requireValue(record.limitations.some(limitation => generations.every(generation => limitation.includes(generation))),
      "Mixed target generations within one operation require a limitation naming every generation");
  }
  return record;
}

export function summarizeEvidence(records) {
  requireValue(Array.isArray(records) && records.length > 0, "Supply at least one operation record");
  const ids = new Set();
  for (const record of records) {
    validateEvidence(record);
    requireValue(!ids.has(record.operationId), "Operation IDs must be unique across input files");
    ids.add(record.operationId);
  }
  const counts = role => Object.fromEntries([...outcomes].map(outcome =>
    [outcome, records.filter(record => record.reportedOutcome[role] === outcome).length]));
  return {
    schemaVersion: 1,
    structureValidation: "PASS",
    verification: "NOT_PERFORMED",
    warning: "Reported outcomes and correlations are declarations; native references were not read or verified. Input order is preserved, not a global execution timeline.",
    reportedCounts: { app: counts("app"), skill: counts("skill") },
    operations: records.map(record => ({
      operationId: record.operationId, expected: record.expected,
      reportedOutcome: { app: record.reportedOutcome.app, skill: record.reportedOutcome.skill },
      targets: record.targets.map(({ id, role, generation, pid, pageId }) =>
        ({ id, role, generation, ...(pid === undefined ? {} : { pid }), ...(pageId === undefined ? {} : { pageId }) })),
      entries: record.entries.map(({ id, source, targetId, generation, nativeRef, summary, sessionId, callId, observedAt }) =>
        ({ id, source, targetId, generation, nativeRef, summary,
          ...(sessionId === undefined ? {} : { sessionId }), ...(callId === undefined ? {} : { callId }),
          ...(observedAt === undefined ? {} : { observedAt }) })),
      correlations: record.correlations.map(({ from, to, basis, value }) => ({ from, to, basis, value })),
      limitations: record.limitations,
    })),
  };
}

function cell(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replace(/[\\`*_\[\]()!]/gu, "\\$&").replaceAll("|", "\\|").replace(/\r?\n/gu, " ");
}

export function markdownReport(report) {
  const lines = ["# Declared Electron evidence", "", "**Structure checked; runtime verification NOT PERFORMED.**",
    "", report.warning, "", "| Operation | Expected | App reported | Skill reported |",
    "| --- | --- | --- | --- |"];
  for (const operation of report.operations) lines.push(`| ${cell(operation.operationId)} | ${cell(operation.expected)} | ${operation.reportedOutcome.app} | ${operation.reportedOutcome.skill} |`);
  for (const operation of report.operations) {
    lines.push("", `## ${cell(operation.operationId)}`, "", "| Evidence | Source / target / generation | Native reference | Summary |", "| --- | --- | --- | --- |");
    for (const entry of operation.entries) lines.push(`| ${cell(entry.id)} | ${cell(`${entry.source} / ${entry.targetId} / ${entry.generation}`)} | ${cell(entry.nativeRef)} | ${cell(entry.summary)} |`);
    for (const link of operation.correlations) lines.push(`- Reported correlation: ${cell(link.from)} → ${cell(link.to)} (${cell(link.basis)}: ${cell(link.value)})`);
    for (const limitation of operation.limitations) lines.push(`- Limitation: ${cell(limitation)}`);
  }
  return `${lines.join("\n")}\n`;
}

function samePath(left, right) {
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function invokedAsEntry(argv = process.argv) {
  if (import.meta.main !== undefined) return import.meta.main;
  if (!argv[1]) return false;
  let invoked;
  try { invoked = realpathSync(argv[1]); }
  catch { throw new Error("Cannot resolve the invoked script path"); }
  return samePath(invoked, realpathSync(fileURLToPath(import.meta.url)));
}

if (invokedAsEntry()) {
  try {
    const args = process.argv.slice(2);
    let format = "json";
    if (args[0] === "--format") { format = args[1]; args.splice(0, 2); }
    requireValue(["json", "markdown"].includes(format) && args.length > 0 && args.every(arg => !arg.startsWith("--")), "usage: summarize-evidence.mjs [--format json|markdown] <record.json> ...");
    const records = [];
    for (const file of args) {
      requireValue((await stat(file)).size <= 1_000_000, "Evidence file exceeds the offline input limit");
      let record;
      try { record = JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/u, "")); }
      catch { throw new Error("Invalid JSON in supplied evidence file"); }
      records.push(record);
    }
    const report = summarizeEvidence(records);
    console.log(format === "json" ? JSON.stringify(report, null, 2) : markdownReport(report).trimEnd());
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
