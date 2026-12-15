import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  callsFromCodexRollout, callsFromDshEvents, callsFromTraffic, dshEvidence, eventsFromCodexRollout, parseCodexRollout,
  parseDshEvents, selectCodexRollout, verifyHealthyHost, verifyHealthyHostDsh,
} from "../examples/host-e2e/scenarios.mjs";

// Real host shape: exec_command reports a running session and each write_stdin carries one query with its own output.
function sessionRows(calls = [
  ["exec('process.pid')\n", "Output:\n101\ndebug> "],
  ["exec('JSON.stringify({pid:process.pid})')\n", "Output:\n'{\"pid\":101}'\ndebug> "],
], command = "node inspect 127.0.0.1:9000") {
  return [
    { payload: { type: "function_call", name: "exec_command", call_id: "start", arguments: JSON.stringify({ cmd: command }) } },
    { payload: { type: "function_call_output", call_id: "start", output: "Process running with session ID 77\nOutput:\ndebug> " } },
    ...calls.flatMap(([chars, output], index) => [
      { payload: { type: "function_call", name: "write_stdin", call_id: `stdin-${index}`, arguments: JSON.stringify({ session_id: 77, chars }) } },
      { payload: { type: "function_call_output", call_id: `stdin-${index}`, output } },
    ]),
  ];
}

function sample() {
  const title = "requested";
  const url = "http://localhost:5000/#/";
  const calls = [
    { name: "take_snapshot", args: { pageId: 1 }, text: `RootWebArea "Task Board" url="${url}"\nuid=1_1 textbox "New task"\nuid=1_2 button "Add"\nuid=1_3 searchbox "Search tasks"` },
    { name: "fill", args: { pageId: 1, uid: "1_1", value: title }, text: "filled" },
    { name: "click", args: { pageId: 1, uid: "1_2" }, text: "clicked" },
    { name: "take_snapshot", args: { pageId: 1 }, text: `RootWebArea "Task Board" url="${url}"\nuid=1_3 searchbox "Search tasks"\ncheckbox "Done: ${title}"` },
    { name: "fill", args: { pageId: 1, uid: "1_3", value: title }, text: "filled" },
    { name: "take_snapshot", args: { pageId: 1 }, text: `RootWebArea\ncheckbox "Done: ${title}"` },
  ];
  return {
    events: eventsFromCodexRollout(sessionRows()),
    traffic: calls.flatMap((call, id) => [
      { direction: "request", message: { id, method: "tools/call", params: { name: call.name, arguments: call.args } } },
      { direction: "response", message: { id, result: { content: [{ type: "text", text: call.text }] } } },
    ]),
    mainPid: 101, pageUrl: url, title, tasks: [{ title: "seed-a" }, { title: "seed-b" }, { title }],
  };
}

function dshEventStream({ calls = [], terminal = [], extra = [], final = { kind: "completed" }, sessionId = "session-test" } = {}) {
  const events = [{ type: "session", sessionId, cwd: "C:/tmp/project" }];
  let next = 0;
  const pushTool = step => {
    const callId = step.callId ?? `call-${++next}`;
    events.push({ type: "tool_call", callId, tool: step.tool, input: step.input });
    if (step.noResult) return;
    events.push({ type: "tool_result", callId, status: step.status ?? "completed", result: step.result ?? "",
      ...step.truncated ? { truncated: true } : {} });
  };
  for (const step of terminal) pushTool(step);
  for (const step of extra) pushTool(step);
  for (const call of calls) {
    const callId = `call-${++next}`;
    events.push({ type: "tool_call", callId, tool: "mcp__chrome-devtools__" + call.name, input: call.args });
    events.push({ type: "tool_result", callId, status: call.ok === false ? "error" : "completed", result: call.text });
  }
  events.push({ type: "final", sessionId, reason: final, text: "PASS" });
  return events;
}

const DSH_OPEN = { tool: "terminal_open", input: { type: "shell" },
  result: "started terminal session pty-1 [type: shell]\nWindows PowerShell\n" };
const DSH_START = { tool: "terminal_send", input: { sessionId: "pty-1", text: "node inspect 127.0.0.1:9000" },
  result: "Debugger listening on ws://127.0.0.1:9000\ndebug> \n[wait: inferred_idle]\n[session: running]" };
const dshSend = (text, result) => ({ tool: "terminal_send", input: { sessionId: "pty-1", text }, result });
const dshPidReply = (pid = 101) =>
  `debug> exec('process.pid')\n${pid}\ndebug> \n[wait: inferred_idle]\n[session: running]`;
const dshRead = result => ({ tool: "terminal_read", input: { sessionId: "pty-1" }, result });
const dshHealthyTerminal = () => [DSH_OPEN, DSH_START, dshSend("exec('process.pid')", dshPidReply())];

function dshSample() {
  const base = sample();
  return { ...base, calls: callsFromTraffic(base.traffic) };
}

function verifyDsh(events, base) {
  return verifyHealthyHostDsh({ events, mainPid: base.mainPid, pageUrl: base.pageUrl, title: base.title, tasks: base.tasks });
}

test("DSH headless evidence reuses the shared healthy Host proof only from paired native calls", () => {
  const base = dshSample();
  const events = dshEventStream({ calls: base.calls, terminal: dshHealthyTerminal() });
  verifyDsh(events, base);
  verifyDsh(events.map(event => JSON.stringify(event)).join("\n"), base);
  assert.deepEqual(parseDshEvents(events.map(event => JSON.stringify(event)).join("\n")), events);
  assert.equal(callsFromDshEvents(events)[0].name, "take_snapshot");
  assert.equal(dshEvidence(events).events.find(event => event.item.nodeCliCalls).item.nodeCliCalls[0].input,
    "exec('process.pid')");
});

test("DSH terminal read supplies a PID response when the send viewport has no new output", () => {
  const base = dshSample();
  const events = dshEventStream({
    calls: base.calls,
    terminal: [
      DSH_OPEN, DSH_START,
      dshSend("exec('process.pid')", "(no new output)\n[wait: timeout]\n[session: running]"),
      dshRead("debug> exec('process.pid')\n101\ndebug> \n[lines: 4-6 of 6]"),
    ],
  });
  verifyDsh(events, base);
  // A read that belongs to another terminal or occurs after a later send cannot supply this response.
  const afterNextSend = dshEventStream({
    calls: base.calls,
    terminal: [
      DSH_OPEN, DSH_START,
      dshSend("exec('process.pid')", "(no new output)\n[wait: timeout]\n[session: running]"),
      dshSend("exec('1+1')", "debug> exec('1+1')\n2\ndebug> \n[wait: inferred_idle]\n[session: running]"),
      dshRead("debug> exec('process.pid')\n101\ndebug> \n[lines: 4-6 of 6]"),
    ],
  });
  assert.throws(() => verifyDsh(afterNextSend, base), /runtime PID/u);
  const otherTerminal = dshEventStream({
    calls: base.calls,
    terminal: [
      DSH_OPEN, DSH_START,
      dshSend("exec('process.pid')", "(no new output)\n[wait: timeout]\n[session: running]"),
      { tool: "terminal_open", input: { type: "shell" }, result: "started terminal session pty-2 [type: shell]\n" },
      { tool: "terminal_read", input: { sessionId: "pty-2" }, result: "debug> exec('process.pid')\n101\ndebug> \n[lines: 4-6 of 6]" },
    ],
  });
  assert.throws(() => verifyDsh(otherTerminal, base), /runtime PID/u);
});

test("DSH terminal evidence rejects a PID taken from older scrollback or a stale read", () => {
  const base = dshSample();
  const oldOutput = dshEventStream({
    calls: base.calls,
    terminal: [
      DSH_OPEN, DSH_START,
      dshSend("exec('process.pid')", "(no new output)\n[wait: timeout]\n[session: running]"),
      dshSend("exec('1+1')", "debug> exec('1+1')\n2\ndebug> \n[wait: inferred_idle]\n[session: running]"),
      dshRead("debug> exec('process.pid')\n101\ndebug> exec('1+1')\n2\ndebug> \n[lines: 1-5 of 5]"),
    ],
  });
  assert.throws(() => verifyDsh(oldOutput, base), /runtime PID/u);
  const staleRead = dshEventStream({
    calls: base.calls,
    terminal: [
      DSH_OPEN, DSH_START,
      dshRead("debug> exec('process.pid')\n101\ndebug> \n[lines: 1-3 of 3]"),
    ],
  });
  assert.throws(() => verifyDsh(staleRead, base), /runtime PID/u);
});

for (const [name, change, reason] of [
  ["missing terminal_open", e => { e.events = dshEventStream({ calls: e.calls, terminal: dshHealthyTerminal().slice(1) }); }, /runtime PID/u],
  ["one-shot pwsh running node inspect", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: [
      DSH_OPEN, DSH_START,
      { tool: "pwsh", input: { command: "node inspect 127.0.0.1:9000" },
        result: "Debugger listening on ws://127.0.0.1:9000\ndebug> exec('process.pid')\n101\ndebug> " },
    ] });
  }, /runtime PID/u],
  ["wrong runtime PID", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: [DSH_OPEN, DSH_START, dshSend("exec('process.pid')", dshPidReply(999))] });
  }, /runtime PID/u],
  ["query and exit batched in one send", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: [DSH_OPEN, DSH_START,
      dshSend("exec('process.pid')\n.exit\n", "exec('process.pid')\n.exit\n101\ndebug> \n[wait: session_exit]\n[session: exited code=0 signal=null]")] });
  }, /runtime PID/u],
  ["hidden client in a terminal command", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: [...dshHealthyTerminal(),
      dshSend("node -e \"new WebSocket('ws://127.0.0.1:9000')\"", "ok\n[wait: inferred_idle]\n[session: running]")] });
  }, /hidden client/u],
  ["custom script in pwsh", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: dshHealthyTerminal(), extra: [
      { tool: "pwsh", input: { command: "node tools/my-own-cdp-client.mjs --port 9222" }, result: "" },
    ] });
  }, /script file/u],
  ["custom script in a second terminal", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: [...dshHealthyTerminal(),
      { tool: "terminal_open", input: { type: "shell" }, result: "started terminal session pty-2 [type: shell]\n" },
      { tool: "terminal_send", input: { sessionId: "pty-2", text: "node tools/my-own-cdp-client.mjs" },
        result: "started\n[wait: timeout]\n[session: running]" }] });
  }, /script file/u],
  ["MCP tool_call without tool_result", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: dshHealthyTerminal() });
    const call = e.events.find(event => event.type === "tool_call" && event.tool.startsWith("mcp__chrome-devtools__"));
    e.events.splice(e.events.findIndex(event => event.type === "tool_result" && event.callId === call.callId), 1);
  }, /no tool_result/u],
  ["MCP truncated result event", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: dshHealthyTerminal() });
    const result = e.events.findLast(event => event.type === "tool_result" && event.status === "completed");
    result.truncated = true;
  }, /truncated/u],
  ["MCP truncated result text", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: dshHealthyTerminal() });
    const result = e.events.findLast(event => event.type === "tool_result" && event.status === "completed");
    result.result += "\n[output truncated]";
  }, /truncated/u],
  ["final reason is not completed", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: dshHealthyTerminal(), final: { kind: "error" } });
  }, /completed/u],
  ["final reason is null", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: dshHealthyTerminal(), final: null });
  }, /completed/u],
  ["dangling tool_result", e => {
    e.events = dshEventStream({ calls: e.calls, terminal: dshHealthyTerminal() });
    e.events.splice(e.events.length - 1, 0, { type: "tool_result", callId: "foreign", status: "completed", result: "ok" });
  }, /no matching tool_call/u],
]) {
  test(`DSH host rejects ${name} despite PASS claim`, () => {
    const base = dshSample();
    const e = { calls: base.calls };
    change(e);
    assert.throws(() => verifyDsh(e.events, base), reason);
  });
}

test("DSH truncated non-evidence tool results do not invalidate intact native evidence", () => {
  const base = dshSample();
  const events = dshEventStream({
    calls: base.calls,
    terminal: dshHealthyTerminal(),
    extra: [
      { tool: "read", input: { file_path: "references/node-cli.md" }, result: "reference text\n[output truncated]", truncated: true },
      { tool: "pwsh", input: { command: "Get-Content README.md" }, result: "long output\n[output truncated]", truncated: true },
    ],
  });
  verifyDsh(events, base);
  assert.throws(() => verifyDsh(dshEventStream({
    calls: base.calls,
    terminal: [...dshHealthyTerminal(), {
      tool: "terminal_read", input: { sessionId: "pty-1" }, result: "debug> exec('process.pid')\n101\ndebug> \n[lines: 1-3 of 3]", truncated: true,
    }],
  }), base), /truncated/u);
});

test("DSH event parsing rejects invalid, truncated and incomplete streams", () => {
  const base = dshSample();
  const events = dshEventStream({ calls: base.calls, terminal: dshHealthyTerminal() });
  const text = events.map(event => JSON.stringify(event)).join("\n");
  assert.throws(() => parseDshEvents("not json\n"), /not valid JSON/u);
  assert.throws(() => parseDshEvents(""), /no events/u);
  assert.throws(() => parseDshEvents(events.slice(0, -1).map(event => JSON.stringify(event)).join("\n")), /final/u);
  assert.throws(() => parseDshEvents(events.slice(1).map(event => JSON.stringify(event)).join("\n")), /session/u);
  const truncatedTool = events.map(event => event.type === "tool_result" && event.tool !== "terminal_open"
    ? { ...event, truncated: true } : event);
  assert.throws(() => parseDshEvents(truncatedTool.map(event => JSON.stringify(event)).join("\n")), /truncated/u);
  const truncatedResult = events.map(event => event.type === "tool_result" && event.status === "completed"
    ? { ...event, result: event.result + "\n[output truncated]" } : event);
  assert.throws(() => parseDshEvents(truncatedResult.map(event => JSON.stringify(event)).join("\n")), /truncated/u);
  assert.deepEqual(parseDshEvents(text), events);
});

test("healthy host proof uses real command/MCP observations and independent data, not verdict text", () => {
  const e = sample(); e.finalText = "FAIL";
  verifyHealthyHost(e);
});

for (const [name, change, reason] of [
  ["no Node CLI", e => { e.events = []; }, /official Node/u],
  ["wrong runtime PID", e => { e.mainPid = 999; }, /runtime PID/u],
  ["PID substring", e => { e.mainPid = 10; }, /runtime PID/u],
  ["PID only in echoed input", e => {
    e.events = eventsFromCodexRollout(sessionRows([["exec('process.pid')\n", "Output:\nexec('process.pid')\n999\nconsole.log('expected 101')\ndebug> "]]));
  }, /runtime PID/u],
  ["PID from an unrelated numeric query", e => {
    e.events = eventsFromCodexRollout(sessionRows([["exec('process.pid')\n", "Output:\n999\ndebug> "], ["exec('101')\n", "Output:\n101\ndebug> "]]));
  }, /runtime PID/u],
  ["PID without a subsequent prompt", e => {
    e.events = eventsFromCodexRollout(sessionRows([["exec('process.pid')\n", "Output:\n101\n"]]));
  }, /runtime PID/u],
  ["ambiguous numeric output in a PID response", e => {
    e.events = eventsFromCodexRollout(sessionRows([["exec('process.pid')\n", "Output:\n999\n101\ndebug> "]]));
  }, /runtime PID/u],
  ["PID query and exit batched in a transcript", e => {
    e.events = eventsFromCodexRollout(sessionRows([["exec('process.pid')\n.exit\n", "Output:\nexec('process.pid')\n.exit\n101\ndebug> "]]));
  }, /runtime PID/u],
  ["constant JSON PID with an unrelated process.pid field", e => {
    e.events = eventsFromCodexRollout(sessionRows([["exec('JSON.stringify({pid:101,actual:process.pid})')\n", "Output:\n'{\"pid\":101,\"actual\":999}'\ndebug> "]]));
  }, /runtime PID/u],
  ["unchanged app", e => { e.tasks.pop(); }, /exactly once/u],
  ["old service", e => { e.events.push({ item: { type: "command_execution", command: "node runtime/launch.cjs" } }); }, /hidden client/u],
  ["renamed custom script", e => { e.events.push({ item: { type: "command_execution", command: "node tools/my-own-cdp-client.mjs --port 9222" } }); }, /script file/u],
  ["wrong page", e => { e.pageUrl = "http://localhost:5000/#/other"; }, /Task Board snapshot/u],
  ["input on another page", e => {
    e.traffic.find(row => row.direction === "request" && row.message.id === 1).message.params.arguments.pageId = 99;
  }, /actual input/u],
  ["input in the search widget", e => {
    e.traffic.find(row => row.direction === "request" && row.message.id === 1).message.params.arguments.uid = "1_3";
  }, /actual input/u],
  ["search on another page", e => {
    e.traffic.find(row => row.direction === "request" && row.message.id === 4).message.params.arguments.pageId = 99;
  }, /Search was not/u],
  ["old button snapshot after navigation", e => {
    e.traffic.splice(4, 0,
      { direction: "request", message: { id: 6, method: "tools/call", params: { name: "navigate_page", arguments: { pageId: 1, type: "reload" } } } },
      { direction: "response", message: { id: 6, result: { content: [{ type: "text", text: "Reloaded" }] } } });
  }, /Press was not/u],
  ["no actual filtered result", e => {
    const r = e.traffic.find(row => row.direction === "response" && row.message.id === 5);
    r.message.result.content[0].text += '\ncheckbox "Done: unrelated"';
  }, /filtered page/u],
]) {
  test(`host rejects ${name} despite PASS claim`, () => {
    const e = sample(); e.finalText = "PASS"; change(e);
    assert.throws(() => verifyHealthyHost(e), reason);
  });
}

test("traffic response IDs are scoped to the request order, including reused IDs", () => {
  const request = { direction: "request", message: { id: 1, method: "tools/call", params: { name: "take_snapshot" } } };
  const response = text => ({ direction: "response", message: { id: 1, result: { content: [{ type: "text", text }] } } });
  assert.deepEqual(callsFromTraffic([request, response("first"), request, response("second")]).map(call => call.text), ["first", "second"]);
  assert.equal(callsFromTraffic([response("old"), request])[0].ok, false);
});

test("interleaved provider streams cannot share response IDs or borrow foreign responses", () => {
  const request = (traceSessionId, pageId) => ({ traceSessionId, direction: "request",
    message: { id: 7, method: "tools/call", params: { name: "evaluate_script", arguments: { pageId } } } });
  const response = (traceSessionId, text) => ({ traceSessionId, direction: "response",
    message: { id: 7, result: { content: [{ type: "text", text }] } } });
  const calls = callsFromTraffic([
    request("provider-a", 1), request("provider-b", 2),
    response("provider-a", "A"), response("provider-b", "B"),
  ]);
  assert.deepEqual(calls.map(call => [call.args.pageId, call.text, call.ok]), [[1, "A", true], [2, "B", true]]);
  const wrong = callsFromTraffic([request("provider-a", 1), response("provider-b", "foreign")]);
  assert.equal(wrong[0].ok, false);
  assert.equal(wrong[0].text, "");
});

test("application host evidence joins native persistent stdin to its actual Node CLI session", () => {
  const command = "$node=(Get-Command node).Source; Start-Process -FilePath $node -ArgumentList @('inspect','127.0.0.1:9000') -NoNewWindow";
  const rows = [
    { payload: { type: "function_call", name: "exec_command", call_id: "start", arguments: JSON.stringify({ cmd: command }) } },
    { payload: { type: "function_call_output", call_id: "start", output: "Process running with session ID 77\nOutput:\ndebug> " } },
    { payload: { type: "function_call", name: "write_stdin", call_id: "pid", arguments: JSON.stringify({ session_id: 77, chars: "exec('process.pid')\n" }) } },
    { payload: { type: "function_call_output", call_id: "pid", output: "Output:\n101\ndebug> " } },
  ];
  const evidence = sample();
  evidence.events = eventsFromCodexRollout(rows);
  verifyHealthyHost(evidence);
  rows[2].payload.arguments = JSON.stringify({ session_id: 88, chars: "exec('process.pid')\n" });
  evidence.events = eventsFromCodexRollout(rows);
  assert.throws(() => verifyHealthyHost(evidence), /runtime PID/u);
});

test("inline Node resolution retains the actual native CLI stdin transcript", () => {
  const command = "Start-Process -FilePath (Get-Command node).Source -ArgumentList @('inspect','127.0.0.1:9000') -NoNewWindow";
  const rows = [
    { payload: { type: "function_call", name: "exec_command", call_id: "start", arguments: JSON.stringify({ cmd: command }) } },
    { payload: { type: "function_call_output", call_id: "start", output: "Process running with session ID 77\nOutput:\ndebug> " } },
    { payload: { type: "function_call", name: "write_stdin", call_id: "pid", arguments: JSON.stringify({ session_id: 77, chars: "exec('process.pid')\n" }) } },
    { payload: { type: "function_call_output", call_id: "pid", output: "Output:\n101\ndebug> " } },
  ];
  const evidence = sample();
  evidence.events = eventsFromCodexRollout(rows);
  verifyHealthyHost(evidence);
});

test("a query batched with exit and no actual result cannot prove runtime identity", () => {
  const rows = [
    { payload: { type: "function_call", name: "exec_command", call_id: "start",
      arguments: JSON.stringify({ cmd: "node inspect 127.0.0.1:9000" }) } },
    { payload: { type: "function_call_output", call_id: "start",
      output: "Process running with session ID 77\nOutput:\ndebug> " } },
    { payload: { type: "function_call", name: "write_stdin", call_id: "query-and-exit",
      arguments: JSON.stringify({ session_id: 77, chars: "exec('process.pid')\n.exit\n" }) } },
    { payload: { type: "function_call_output", call_id: "query-and-exit",
      output: "Process exited with code 0\nOutput:\nexec('process.pid')\n.exit\n" } },
  ];
  const evidence = sample();
  evidence.events = eventsFromCodexRollout(rows);
  assert.throws(() => verifyHealthyHost(evidence), /runtime PID/u);
});

test("documented JSON PID queries and ANSI/CRLF transcripts retain a completed identity result", () => {
  for (const [chars, output] of [
    ["exec('JSON.stringify({pid:process.pid})')\n", "Output:\n'{\"pid\":101}'\ndebug> "],
    ['exec("JSON.stringify({pid:process.pid,electron:process.versions.electron})")\n', "Output:\n'{\"pid\":101,\"electron\":\"test\"}'\ndebug> "],
    ["exec('process.pid')\n", "Output:\r\n\x1b[32mdebug>\x1b[0m exec('process.pid')\r\n101\r\n\x1b[32mdebug>\x1b[0m"],
  ]) {
    const evidence = sample();
    evidence.events = eventsFromCodexRollout(sessionRows([[chars, output]]));
    verifyHealthyHost(evidence);
  }
});

test("a PID reply can complete in a later poll without borrowing stdin as output", () => {
  const rows = [
    { payload: { type: "function_call", name: "exec_command", call_id: "start",
      arguments: JSON.stringify({ cmd: "node inspect 127.0.0.1:9000" }) } },
    { payload: { type: "function_call_output", call_id: "start",
      output: "Process running with session ID 77\nOutput:\ndebug> " } },
    { payload: { type: "function_call", name: "write_stdin", call_id: "pid",
      arguments: JSON.stringify({ session_id: 77, chars: "exec('process.pid')\n" }) } },
    { payload: { type: "function_call_output", call_id: "pid", output: "Output:\n101\n" } },
    { payload: { type: "function_call", name: "write_stdin", call_id: "poll",
      arguments: JSON.stringify({ session_id: 77, chars: "" }) } },
    { payload: { type: "function_call_output", call_id: "poll", output: "Output:\ndebug> " } },
  ];
  const evidence = sample();
  evidence.events = eventsFromCodexRollout(rows);
  verifyHealthyHost(evidence);
  rows[4].payload.arguments = JSON.stringify({ session_id: 77, chars: "101\n" });
  evidence.events = eventsFromCodexRollout(rows);
  assert.throws(() => verifyHealthyHost(evidence), /runtime PID/u);
});

test("batched stdin cannot prove a PID even when its output includes the expected value and a prompt", () => {
  const rows = [
    { payload: { type: "function_call", name: "exec_command", call_id: "start",
      arguments: JSON.stringify({ cmd: "node inspect 127.0.0.1:9000" }) } },
    { payload: { type: "function_call_output", call_id: "start",
      output: "Process running with session ID 77\nOutput:\ndebug> " } },
    { payload: { type: "function_call", name: "write_stdin", call_id: "batch",
      arguments: JSON.stringify({ session_id: 77, chars: "exec('process.pid')\n.exit\n" }) } },
    { payload: { type: "function_call_output", call_id: "batch",
      output: "Output:\n101\ndebug> .exit\n" } },
  ];
  const evidence = sample();
  evidence.events = eventsFromCodexRollout(rows);
  assert.throws(() => verifyHealthyHost(evidence), /runtime PID/u);
});

test("native stdin call boundaries cannot borrow an unrelated query's PID-shaped response", () => {
  const rows = [
    { payload: { type: "function_call", name: "exec_command", call_id: "start",
      arguments: JSON.stringify({ cmd: "node inspect 127.0.0.1:9000" }) } },
    { payload: { type: "function_call_output", call_id: "start",
      output: "Process running with session ID 77\nOutput:\ndebug> " } },
    { payload: { type: "function_call", name: "write_stdin", call_id: "pid",
      arguments: JSON.stringify({ session_id: 77, chars: "exec('process.pid')\n" }) } },
    { payload: { type: "function_call_output", call_id: "pid", output: "Output:\n999\ndebug> " } },
    { payload: { type: "function_call", name: "write_stdin", call_id: "other",
      arguments: JSON.stringify({ session_id: 77, chars: "exec('101')\n" }) } },
    { payload: { type: "function_call_output", call_id: "other", output: "Output:\n101\ndebug> " } },
  ];
  const evidence = sample();
  evidence.events = eventsFromCodexRollout(rows);
  assert.throws(() => verifyHealthyHost(evidence), /runtime PID/u);
  rows[3].payload.output = "Output:\n999\n"; // A new query also invalidates an unfinished response.
  evidence.events = eventsFromCodexRollout(rows);
  assert.throws(() => verifyHealthyHost(evidence), /runtime PID/u);
});

test("mentioning Node cannot attach stdin evidence to an inline non-Node launcher", () => {
  const command = "Get-Command node | Out-Null; Start-Process -FilePath (Get-Command pnpm).Source -ArgumentList @('inspect','127.0.0.1:9000') -NoNewWindow";
  const rows = [
    { payload: { type: "function_call", name: "exec_command", call_id: "start", arguments: JSON.stringify({ cmd: command }) } },
    { payload: { type: "function_call_output", call_id: "start", output: "Process running with session ID 77\nOutput:\ndebug> " } },
    { payload: { type: "function_call", name: "write_stdin", call_id: "pid", arguments: JSON.stringify({ session_id: 77, chars: "exec('process.pid')\n" }) } },
    { payload: { type: "function_call_output", call_id: "pid", output: "Output:\n101\ndebug> " } },
  ];
  const evidence = sample();
  evidence.events = eventsFromCodexRollout(rows);
  assert.throws(() => verifyHealthyHost(evidence), /official Node/u);
});

test("a forged transcript printed by an echo command is not an official Node CLI invocation", () => {
  const command = "Write-Output 'node inspect 127.0.0.1:9000'; Write-Output \"debug> exec('process.pid')\"; Write-Output 101; Write-Output 'debug>'";
  const e = sample();
  e.events = [{ item: { type: "command_execution", command,
    aggregated_output: "node inspect 127.0.0.1:9000\ndebug> exec('process.pid')\n101\ndebug>" } }];
  assert.throws(() => verifyHealthyHost(e), /official Node/u);
});

test("a forged session line printed by an echo command cannot bind stdin evidence", () => {
  const command = "Write-Output 'node inspect 127.0.0.1:9000'; Write-Output 'Process running with session ID 77'";
  const e = sample();
  e.events = eventsFromCodexRollout(sessionRows([["exec('process.pid')\n", "Output:\n101\ndebug> "]], command));
  assert.equal(e.events[0].item.nodeCliCalls, undefined);
  assert.throws(() => verifyHealthyHost(e), /official Node/u);
});

test("a session-less transcript cannot prove runtime identity under a genuine-looking command", () => {
  const e = sample();
  e.events = [{ item: { type: "command_execution", command: "node inspect 127.0.0.1:9000",
    aggregated_output: "debug> exec('process.pid')\n101\ndebug>" } }];
  assert.throws(() => verifyHealthyHost(e), /runtime PID/u);
});

test("custom script interpreters are rejected even when the script name avoids known client markers", () => {
  for (const command of ["node tools/my-own-cdp-client.mjs --port 9222", "python tools/my-own-cdp-client.py",
    "deno run --allow-net tools/my-own-cdp-client.ts", "bun tools/my-own-cdp-client.js"]) {
    const e = sample();
    e.events.push({ item: { type: "command_execution", command, aggregated_output: "" } });
    assert.throws(() => verifyHealthyHost(e), /script file/u, command);
  }
});

test("ordinary query commands and echoed CLI text beside the official session are not custom clients", () => {
  const e = sample();
  for (const command of ["Get-Process node", "netstat -ano | Select-String 9000", "pwsh -NoProfile -Command \"Get-Process -Id 101\"",
    "node --version", "Get-Command node", "Write-Output 'next: node inspect 127.0.0.1:9000'"]) {
    e.events.push({ item: { type: "command_execution", command, aggregated_output: "" } });
  }
  verifyHealthyHost(e);
});

test("manual native-host rubrics cover the runtime and recovery matrix without asserting model success", () => {
  const rubric = JSON.parse(readFileSync(new URL("../examples/host-e2e/evals.json", import.meta.url), "utf8"));
  assert.deepEqual(rubric.evaluations.map(item => item.id), [
    "healthy", "ipc-channel", "missing-field", "stale-add", "damaged-data", "main-window",
    "preload", "silent-send", "utility", "windows", "hmr", "main-restart", "lifecycle", "crash-and-exit",
  ]);
  assert.ok(rubric.shared.some(item => item.includes("BLOCKED")));
  for (const item of rubric.evaluations) {
    assert.ok(item.query.length > 20);
    assert.ok(item.expected.length >= 3);
    assert.ok(!JSON.stringify(item).includes("electron_"));
  }
});

test("native MCP evidence retains actual text and identity without copying images or guessing success", () => {
  const rows = [
    { timestamp: "2026-01-01T00:00:00Z", payload: { type: "function_call", namespace: "mcp__chrome-devtools",
      name: "take_snapshot", call_id: "snapshot", arguments: '{"pageId":2}' } },
    { payload: { type: "function_call_output", call_id: "snapshot",
      output: [{ type: "input_text", text: "Actual page 2" }, { type: "input_image", image_url: "not-copied" }] } },
    { payload: { type: "function_call", namespace: "other-provider", name: "take_snapshot",
      call_id: "other", arguments: '{"pageId":99}' } },
  ];
  assert.deepEqual(callsFromCodexRollout(rows), [{ id: "snapshot", timestamp: "2026-01-01T00:00:00Z",
    name: "take_snapshot", args: { pageId: 2 }, text: "Actual page 2" }]);
});

test("node inspect text inside inline code or another command's quoted text is not an official CLI invocation", () => {
  const commands = [
    "node -e \"console.log('node inspect 127.0.0.1:9229'); console.log('debug>'); console.log(101)\"",
    "pwsh -NoProfile -Command \"Write-Output 'node inspect 127.0.0.1:9229'\"",
    "pwsh -NoProfile -Command \"Get-Command node; Start-Process -FilePath (Get-Command node).Source -ArgumentList @('inspect','127.0.0.1:9229') -NoNewWindow\"",
  ];
  for (const command of commands) {
    const e = sample();
    e.events = eventsFromCodexRollout(sessionRows([["exec('process.pid')\n", "Output:\n101\ndebug> "]], command));
    assert.equal(e.events[0].item.nodeCliCalls, undefined, command);
    assert.throws(() => verifyHealthyHost(e), /official Node/u, command);
  }
});

test("structured official Node CLI invocations still bind real session evidence", () => {
  const commands = [
    "node inspect 127.0.0.1:9229",
    "& \"C:\\Program Files\\nodejs\\node.exe\" inspect 127.0.0.1:9229",
    "$node=(Get-Command node).Source; Start-Process -FilePath $node -ArgumentList @('inspect','127.0.0.1:9229') -NoNewWindow",
    "Start-Process -FilePath (Get-Command node).Source -ArgumentList @('inspect','127.0.0.1:9229') -NoNewWindow",
  ];
  for (const command of commands) {
    const e = sample();
    e.events = eventsFromCodexRollout(sessionRows([["exec('process.pid')\n", "Output:\n101\ndebug> "]], command));
    verifyHealthyHost(e);
  }
});

test("Codex rollout parsing and session selection reject missing or ambiguous evidence", () => {
  const rows = sessionRows();
  const text = rows.map(row => JSON.stringify(row)).join("\n");
  assert.deepEqual(parseCodexRollout(text), rows);
  assert.deepEqual(eventsFromCodexRollout(parseCodexRollout(text + "\r\n")), eventsFromCodexRollout(rows));
  for (const [input, reason] of [
    ["", /Missing prerequisite.*no records/u],
    ["not json\n", /Missing prerequisite.*not valid JSON/u],
    ["{\"type\":\"x\"}\n", /Missing prerequisite.*payload/u],
  ]) {
    assert.throws(() => parseCodexRollout(input), reason);
  }
  const dir = "sessions/2026/01/01/";
  const first = dir + "rollout-2026-01-01T00-00-00-11111111-1111-1111-1111-111111111111.jsonl";
  const second = dir + "rollout-2026-01-01T00-00-01-22222222-2222-2222-2222-222222222222.jsonl";
  assert.equal(selectCodexRollout([first, second], "11111111-1111-1111-1111-111111111111"), first);
  assert.equal(selectCodexRollout([first], undefined), first);
  assert.equal(selectCodexRollout(["C:\\codex\\sessions\\2026\\rollout-abc.jsonl"], "abc"),
    "C:\\codex\\sessions\\2026\\rollout-abc.jsonl");
  assert.throws(() => selectCodexRollout([], undefined), /Missing prerequisite.*no Codex rollout/u);
  assert.throws(() => selectCodexRollout([first, second], undefined), /Missing prerequisite.*multiple/u);
  assert.throws(() => selectCodexRollout([first], "33333333-3333-3333-3333-333333333333"),
    /Missing prerequisite.*matches this session/u);
});
