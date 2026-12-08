import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { callsFromCodexRollout, callsFromTraffic, eventsFromCodexRollout, verifyHealthyHost } from "../examples/host-e2e/scenarios.mjs";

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
    events: [{ item: { type: "command_execution", command: "node inspect 127.0.0.1:9000",
      aggregated_output: "debug> exec('process.pid')\n101\ndebug>" } }],
    traffic: calls.flatMap((call, id) => [
      { direction: "request", message: { id, method: "tools/call", params: { name: call.name, arguments: call.args } } },
      { direction: "response", message: { id, result: { content: [{ type: "text", text: call.text }] } } },
    ]),
    mainPid: 101, pageUrl: url, title, tasks: [{ title: "seed-a" }, { title: "seed-b" }, { title }],
  };
}

test("healthy host proof uses real command/MCP observations and independent data, not verdict text", () => {
  const e = sample(); e.finalText = "FAIL";
  verifyHealthyHost(e);
});

for (const [name, change, reason] of [
  ["no Node CLI", e => { e.events = []; }, /official Node/u],
  ["wrong runtime PID", e => { e.mainPid = 999; }, /runtime PID/u],
  ["PID substring", e => { e.mainPid = 10; }, /runtime PID/u],
  ["PID only in echoed input", e => {
    e.events[0].item.aggregated_output = "debug> exec('process.pid')\n999\nconsole.log('expected 101')\ndebug>";
  }, /runtime PID/u],
  ["PID from an unrelated numeric query", e => {
    e.events[0].item.aggregated_output = "debug> exec('process.pid')\n999\ndebug> exec('101')\n101\ndebug>";
  }, /runtime PID/u],
  ["PID without a subsequent prompt", e => {
    e.events[0].item.aggregated_output = "debug> exec('process.pid')\n101";
  }, /runtime PID/u],
  ["ambiguous numeric output in a PID response", e => {
    e.events[0].item.aggregated_output = "debug> exec('process.pid')\n999\n101\ndebug>";
  }, /runtime PID/u],
  ["PID query and exit batched in a transcript", e => {
    e.events[0].item.aggregated_output = "debug> exec('process.pid')\n.exit\n101\ndebug>";
  }, /runtime PID/u],
  ["constant JSON PID with an unrelated process.pid field", e => {
    e.events[0].item.aggregated_output = "debug> exec('JSON.stringify({pid:101,actual:process.pid})')\n'{\"pid\":101,\"actual\":999}'\ndebug>";
  }, /runtime PID/u],
  ["unchanged app", e => { e.tasks.pop(); }, /exactly once/u],
  ["old service", e => { e.events.push({ item: { type: "command_execution", command: "node runtime/launch.cjs" } }); }, /hidden client/u],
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
  for (const transcript of [
    "debug> exec('JSON.stringify({pid:process.pid})')\n'{\"pid\":101}'\ndebug>",
    'debug> exec("JSON.stringify({pid:process.pid,electron:process.versions.electron})")\n\'{"pid":101,"electron":"test"}\'\ndebug>',
    "\x1b[32mdebug>\x1b[0m exec('process.pid')\r\n101\r\n\x1b[32mdebug>\x1b[0m",
  ]) {
    const evidence = sample();
    evidence.events[0].item.aggregated_output = transcript;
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
    { timestamp: "2026-01-01T00:00:00Z", payload: { type: "function_call", namespace: "mcp__chrome_devtools",
      name: "take_snapshot", call_id: "snapshot", arguments: '{"pageId":2}' } },
    { payload: { type: "function_call_output", call_id: "snapshot",
      output: [{ type: "input_text", text: "Actual page 2" }, { type: "input_image", image_url: "not-copied" }] } },
    { payload: { type: "function_call", namespace: "other-provider", name: "take_snapshot",
      call_id: "other", arguments: '{"pageId":99}' } },
  ];
  assert.deepEqual(callsFromCodexRollout(rows), [{ id: "snapshot", timestamp: "2026-01-01T00:00:00Z",
    name: "take_snapshot", args: { pageId: 2 }, text: "Actual page 2" }]);
});
