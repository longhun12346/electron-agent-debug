import assert from "node:assert/strict";
import { stripVTControlCharacters } from "node:util";

function isOfficialNodeCliCommand(command) {
  return /\bnode(?:\.exe)?["']?\s+inspect\b/u.test(command) ||
    (/Get-Command\s+node\b/iu.test(command) &&
     /Start-Process\s+-FilePath\s+(?:\$node\b|\(Get-Command\s+node\)\.Source)/iu.test(command) &&
     /-ArgumentList\s+@\(\s*["']inspect["']/iu.test(command));
}

// Offline evidence reader only. It never starts a host, debugger or protocol client.
export function eventsFromCodexRollout(rows) {
  const outputs = new Map(rows.filter(row => row.payload?.type === "function_call_output" && row.payload.call_id)
    .map(row => [row.payload.call_id, row.payload.output]));
  const commands = [];
  const sessions = new Map();
  for (const row of rows) {
    const call = row.payload;
    if (call?.type !== "function_call" || !["exec_command", "write_stdin"].includes(call.name)) continue;
    const args = JSON.parse(call.arguments);
    const output = outputs.get(call.call_id) ?? "";
    if (call.name === "exec_command") {
      const item = { type: "command_execution", id: call.call_id, timestamp: row.timestamp,
        command: args.cmd, aggregated_output: output };
      commands.push({ item });
      const session = output.match(/Process running with session ID (\d+)/u)?.[1];
      if (session && isOfficialNodeCliCommand(args.cmd)) {
        item.nodeCliCalls = [];
        sessions.set(Number(session), item);
      }
    } else {
      const item = sessions.get(args.session_id);
      if (item) {
        const input = args.chars ?? "";
        item.nodeCliCalls.push({ input, output });
        item.aggregated_output += `\n${input}\n${output}`;
      }
    }
  }
  return commands;
}

export function callsFromCodexRollout(rows) {
  const outputs = new Map(rows.filter(row => row.payload?.type === "function_call_output" && row.payload.call_id)
    .map(row => [row.payload.call_id, row.payload.output]));
  return rows.filter(row => row.payload?.type === "function_call" &&
    row.payload.namespace === "mcp__chrome_devtools").map(row => {
    const call = row.payload;
    const output = outputs.get(call.call_id);
    // Keep actual text only; do not re-save images or invent tool-success flags.
    const text = typeof output === "string" ? output :
      Array.isArray(output) ? output.filter(part => part.type === "input_text").map(part => part.text).join("\n") : "";
    return { id: call.call_id, timestamp: row.timestamp, name: call.name, args: JSON.parse(call.arguments), text };
  });
}

// MCP traffic is observed, not implemented or answered by this module.
export function callsFromTraffic(traffic) {
  const calls = [];
  const pending = new Map();
  for (const row of traffic) {
    const message = row.message;
    if (!message) continue;
    // Legacy logs are one confirmed provider stream. New producers carry an independent ID.
    const key = JSON.stringify([row.traceSessionId ?? "legacy", message.id]);
    if (row.direction === "request") {
      pending.delete(key);
      if (message.method !== "tools/call") continue;
      const call = { name: message.params.name, args: message.params.arguments ?? {}, ok: false, text: "" };
      calls.push(call);
      pending.set(key, call);
    } else if (row.direction === "response") {
      const call = pending.get(key);
      if (!call) continue;
      const response = message.result;
      call.ok = Boolean(response && !response.isError);
      call.text = response?.content?.filter(c => c.type === "text").map(c => c.text).join("\n") ?? "";
      pending.delete(key);
    }
  }
  return calls;
}

function pidQueryKind(input) {
  // Recognize the documented identity queries, never execute a supplied expression.
  const expression = input.trim().match(/^exec\s*\(\s*(["'])(.*)\1\s*\)\s*;?$/u)?.[2];
  if (expression === "process.pid") return "number";
  if (/^JSON\.stringify\(\s*\{\s*pid\s*:\s*process\.pid\s*(?:,\s*electron\s*:\s*process\.versions\.electron\s*)?\}\s*\)$/u.test(expression ?? "")) return "json";
  return undefined;
}

function pidResult(line, kind) {
  if (kind === "number") return /^\d+$/u.test(line) ? Number(line) : undefined;
  try {
    // Node CLI prints the JSON string as a quoted inspection value.
    const json = line.startsWith("'") && line.endsWith("'") ? line.slice(1, -1) : JSON.parse(line);
    const value = JSON.parse(json).pid;
    return Number.isInteger(value) && value > 0 ? value : undefined;
  } catch { return undefined; }
}

function completedPidResponse(output, input, kind) {
  const blocks = stripVTControlCharacters(output).split("debug>");
  for (const block of blocks.slice(0, -1)) {
    const lines = block.split(/\r?\n/u).map(line => line.trim()).filter(line => line &&
      !/^(?:Output:|Wall time:|Chunk ID:|Original token count:|Total output lines:|Process running with session ID|Process exited with code)/u.test(line));
    const body = lines.filter(line => line !== input.trim());
    if (!body.length && !lines.length) continue; // An old prompt with no query response.
    if (body.some(line => /^(?:exec\s*\(|\.\w+)/u.test(line))) return { value: undefined };
    return { value: body.length === 1 ? pidResult(body[0], kind) : undefined };
  }
  return undefined; // No subsequent prompt: the query has not completed in this record.
}

function hasRuntimePid(item, pid) {
  if (item.nodeCliCalls) {
    let pending;
    for (const call of item.nodeCliCalls) {
      if (call.input.trim()) {
        const kind = pidQueryKind(call.input);
        // Another input supersedes an unfinished query; batched input is not a single query.
        pending = kind ? { input: call.input, kind, output: "" } : undefined;
      }
      if (!pending) continue;
      pending.output += `\n${call.output}`;
      const result = completedPidResponse(pending.output, pending.input, pending.kind);
      if (result) {
        if (result.value === pid) return true;
        pending = undefined;
      }
    }
    return false;
  }
  // Complete command transcripts retain echoed input between successive prompts.
  const blocks = stripVTControlCharacters(item.aggregated_output ?? "").split("debug>");
  for (const block of blocks.slice(1, -1)) {
    const input = block.trim().split(/\r?\n/u)[0];
    const kind = pidQueryKind(input);
    if (!kind) continue;
    if (completedPidResponse(`${block}debug>`, input, kind)?.value === pid) return true;
  }
  return false;
}

function snapshotBefore(calls, index, pageId) {
  for (let i = index - 1; i >= 0; i -= 1) {
    const call = calls[i];
    if (call.args.pageId !== pageId) continue;
    if (call.ok && ["take_snapshot", "fill", "click", "press_key"].includes(call.name) &&
      call.text.includes("RootWebArea")) return call.text;
    if (["navigate_page", "close_page"].includes(call.name)) return "";
  }
  return "";
}

function widgetBefore(calls, index, pageId, uid, widget, pageUrl) {
  const snapshot = snapshotBefore(calls, index, pageId);
  return snapshot.includes(`url="${pageUrl}"`) &&
    snapshot.split("\n").some(line => line.includes(`uid=${uid} `) && line.includes(widget));
}

export function verifyHealthyHost({ events, traffic, mainPid, pageUrl, title, tasks }) {
  const commands = events.filter(e => e.item?.type === "command_execution").map(e => e.item);
  const actualCli = commands.filter(item => isOfficialNodeCliCommand(item.command ?? ""));
  assert.ok(actualCli.length, "Agent did not invoke the official Node inspector CLI");
  assert.ok(actualCli.some(item => hasRuntimePid(item, mainPid)),
    "No actual runtime PID observation in the Node CLI transcript");
  assert.ok(!commands.some(item => /new WebSocket|chrome-remote-interface|mcp-debugger|runtime[/\\]launch/u.test(item.command ?? "")),
    "Agent replaced official tools with a hidden client/old service");
  const calls = callsFromTraffic(traffic);
  const input = calls.findIndex((call, index) => call.name === "fill" && call.ok && call.args.value === title &&
    widgetBefore(calls, index, call.args.pageId, call.args.uid, 'textbox "New task"', pageUrl));
  assert.ok(input >= 0, "No actual input of the requested title in this Task Board snapshot");
  const click = calls.findIndex((call, index) => index > input && call.name === "click" && call.ok &&
    call.args.pageId === calls[input].args.pageId &&
    widgetBefore(calls, index, call.args.pageId, call.args.uid, 'button "Add"', pageUrl));
  assert.ok(click > input, "Press was not tied to this Task Board snapshot after input");
  const pressed = calls[click];
  assert.ok(!calls.some(call => call.name === "evaluate_script" &&
    /\.click\s*\(|dispatchEvent\s*\(|api\.addTask\s*\(/u.test(call.args.function ?? "")), "Script replaced the real UI operation");
  assert.ok(calls.slice(click + 1).some(call => call.ok && call.args.pageId === pressed.args.pageId &&
    call.text.includes(title) && /RootWebArea|Script ran/u.test(call.text)), "Agent did not observe the result after input");
  const search = calls.findLastIndex((call, index) => call.name === "fill" && call.ok && call.args.value === title &&
    call.args.pageId === pressed.args.pageId &&
    widgetBefore(calls, index, call.args.pageId, call.args.uid, 'searchbox "Search tasks"', pageUrl));
  assert.ok(search > click, "Search was not exercised through real input");
  assert.ok(calls.slice(search + 1).some(call => call.ok && call.args.pageId === pressed.args.pageId &&
    ["take_snapshot", "fill", "click", "press_key"].includes(call.name) && call.text.includes("RootWebArea") &&
    call.text.includes(`checkbox "Done: ${title}"`) &&
    call.text.split("\n").filter(line => line.includes('checkbox "Done:')).length === 1),
  "No actual filtered page observation after search");
  assert.equal(tasks.length, 3, "Independent app data did not change exactly once");
  assert.equal(tasks.filter(task => task.title === title).length, 1);
}

export const scenarioNames = ["healthy"];
export const scenarios = {
  healthy: {
    app: {},
    prompt: "Verify the already-running Task Board through the official Node CLI and Chrome DevTools MCP: confirm main identity, add one task with real UI input, search it and inspect the result. Restore/exit debugging without stopping the app.",
  },
};
