// Evaluation-only transparent wiretap. It does not implement/answer MCP requests.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { fixtureEnvironment } from "../vue-vite-app/support.mjs";

const [entry, trace, ...args] = process.argv.slice(2);
const traceSessionId = randomUUID();
if (!entry || !trace) throw new Error("Provide the actual external MCP entry and trace path");
function record(direction, value) {
  appendFileSync(trace, `${JSON.stringify({
    traceSessionId, observedAt: new Date().toISOString(), direction, ...value,
  })}\n`);
}
const child = spawn(process.execPath, [entry, ...args], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true,
  env: fixtureEnvironment({ CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS: "1", CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: "1" }) });
for (const [source, target, direction] of [
  [process.stdin, child.stdin, "request"], [child.stdout, process.stdout, "response"],
]) {
  let pending = "";
  const decoder = new StringDecoder("utf8");
  source.on("data", chunk => {
    target.write(chunk); // unmodified provider/host bytes
    pending += decoder.write(chunk);
    const lines = pending.split("\n"); pending = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      try { record(direction, { message: JSON.parse(line) }); }
      catch { record(direction, { malformed: true }); }
    }
  });
  source.on("end", () => {
    pending += decoder.end();
    if (pending.trim()) record(direction, { malformed: true });
  });
}
process.stdin.on("end", () => child.stdin.end());
child.stdin.on("error", () => {});
child.on("error", () => { process.stdin.destroy(); process.exitCode = 1; });
child.on("exit", code => { process.stdin.destroy(); process.exitCode = code ?? 1; });
