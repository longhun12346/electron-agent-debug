import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { stopTree } from "../examples/vue-vite-app/support.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("wiretap forwards exact bytes and records UTF-8 split across chunks without corruption", { timeout: 10_000 }, async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "electron-wiretap-test-"));
  let child;
  t.after(async () => {
    if (child) await stopTree(child);
    const actual = await realpath(directory);
    assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
    assert.ok(path.basename(actual).startsWith("electron-wiretap-test-"));
    await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const provider = path.join(directory, "byte-echo.mjs");
  const trace = path.join(directory, "trace.jsonl");
  // Generic byte echo fixture, not a debugging or MCP implementation.
  await writeFile(provider, `
const chunks = [];
process.stdin.on("data", chunk => chunks.push(chunk));
process.stdin.on("end", () => {
  const received = Buffer.concat(chunks).toString("utf8");
  const bytes = Buffer.from(JSON.stringify({id:1,received}) + "\\n");
  const split = bytes.indexOf(Buffer.from("中文")) + 1;
  process.stdout.write(bytes.subarray(0, split));
  setTimeout(() => process.stdout.end(bytes.subarray(split)), 75);
});
`);
  child = spawn(process.execPath, ["examples/host-e2e/mcp-trace.mjs", provider, trace],
    { cwd: root, stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true });
  const stdout = [];
  let stderr = "";
  child.stdout.on("data", chunk => stdout.push(chunk));
  child.stderr.on("data", chunk => { stderr += chunk; });
  let timer;
  const exited = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Byte echo deadline")), 5000);
    child.once("error", reject);
    child.once("exit", resolve);
  });
  const request = Buffer.from(`${JSON.stringify({ id: 1, value: "中文" })}\n`);
  const split = request.indexOf(Buffer.from("中文")) + 1;
  child.stdin.write(request.subarray(0, split));
  await delay(75);
  child.stdin.end(request.subarray(split));
  let code;
  try { code = await exited; }
  finally { clearTimeout(timer); }
  assert.equal(code, 0, stderr);
  const received = request.toString("utf8");
  assert.equal(Buffer.concat(stdout).toString("utf8"), `${JSON.stringify({ id: 1, received })}\n`);
  const records = (await readFile(trace, "utf8")).trim().split("\n").map(JSON.parse);
  assert.match(records[0].traceSessionId, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u);
  assert.equal(records[1].traceSessionId, records[0].traceSessionId);
  for (const record of records) {
    assert.match(record.observedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u);
    assert.ok(Number.isFinite(Date.parse(record.observedAt)));
  }
  assert.deepEqual(records.map(({ traceSessionId, observedAt, ...record }) => record), [
    { direction: "request", message: { id: 1, value: "中文" } },
    { direction: "response", message: { id: 1, received } },
  ]);
});
