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
      if (session && isOfficialNodeCliCommand(args.cmd)) sessions.set(Number(session), item);
    } else {
      const item = sessions.get(args.session_id);
      if (item) item.aggregated_output += `\n${args.chars ?? ""}\n${output}`;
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

function hasRuntimePid(output, pid) {
  const text = stripVTControlCharacters(output);
  if (!text.includes("debug>") || !text.includes("process.pid")) return false;
  return text.split(/\r?\n/u).some(line => {
    const value = line.trim();
    if (value === String(pid)) return true;
    return value.startsWith("'{") && new RegExp(`"pid":\\s*${pid}(?=\\s*[,}])`, "u").test(value);
  });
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
  assert.ok(actualCli.some(item => hasRuntimePid(item.aggregated_output ?? "", mainPid)),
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
