import assert from "node:assert/strict";
import { stripVTControlCharacters } from "node:util";

// A statement that starts with one of these only prints its arguments: CLI text quoted inside it is data, not an invocation.
const TEXT_OUTPUT_COMMAND = /^(?:Write-Output|Write-Host|Write-Error|Write-Warning|Write-Verbose|Write-Debug|Write-Information|echo|printf)$/iu;
// Interpreters that run a named script file directly; the official `node inspect` CLI takes no script file.
const SCRIPT_RUNNER = /^(?:node|python3?(?:\.\d+)?|py|deno|bun)(?:\.exe)?$/iu;
const SCRIPT_FILE = /\.(?:mjs|cjs|js|mts|cts|ts|jsx|tsx|py)$/iu;
// Official Node CLI shape: node/node.exe heads the statement and `inspect` is its first non-flag argument.
const NODE_BINARY = /^(?:node|node\.exe)$/iu;
const NODE_GET_COMMAND = /^(?:\(\s*Get-Command\s+node(?:\.exe)?\s*\)\.Source|Get-Command\s+node(?:\.exe)?)$/iu;

// Quote-aware scan: separators and whitespace inside '...' / "..." belong to the string, not to the statement.
function statementsOf(command) {
  const statements = [];
  let text = "";
  let tokens = [];
  let token = "";
  let quote = "";
  let started = false;
  const endToken = () => { if (started) tokens.push(token); token = ""; started = false; };
  const endStatement = () => { endToken(); statements.push({ text, tokens }); text = ""; tokens = []; };
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index];
    const next = command[index + 1];
    if (quote) {
      if (quote === "'" && char === "'" && next === "'") { token += "'"; text += "''"; index += 1; continue; }
      if (quote === '"' && char === "`" && next) { token += next; text += char + next; index += 1; continue; }
      if (char === quote) quote = "";
      else token += char;
      text += char;
      continue;
    }
    if (char === "'" || char === '"') { quote = char; started = true; text += char; continue; }
    if (char === ";" || char === "\n" || char === "\r" || char === "|" || (char === "&" && next === "&")) {
      endStatement();
      if (char === "&") index += 1;
      continue;
    }
    if (/\s/u.test(char)) { endToken(); text += char; continue; }
    token += char;
    started = true;
    text += char;
  }
  endStatement();
  return statements;
}

function nonEchoStatements(command) {
  return statementsOf(command).filter(({ tokens }) => !TEXT_OUTPUT_COMMAND.test(tokens.find(token => token !== "&") ?? ""));
}

function isOfficialNodeCliCommand(command) {
  const nodeVariables = new Map();
  for (const { tokens } of nonEchoStatements(command)) {
    const joined = tokens.join(" ");
    const assignment = joined.match(/^\$([A-Za-z_]\w*)\s*=\s*(.+)$/u);
    if (assignment) {
      nodeVariables.set(assignment[1].toLowerCase(), NODE_GET_COMMAND.test(assignment[2].trim()));
      continue;
    }
    if (isNodeInspectTokens(tokens) || isStartProcessNodeInspect(tokens, nodeVariables)) return true;
  }
  return false;
}

function isNodeInspectTokens(tokens) {
  const head = tokens.findIndex(token => token !== "&");
  if (head < 0 || !NODE_BINARY.test(tokens[head].split(/[/\\]/u).pop())) return false;
  for (const token of tokens.slice(head + 1)) {
    if (token.startsWith("-")) {
      // Inline evaluation flags consume the next argument and are never the official CLI.
      if (/^-(?:e|p)$/iu.test(token) || /^--(?:eval|print)(?:=|$)/iu.test(token)) return false;
      continue;
    }
    return token.toLowerCase() === "inspect";
  }
  return false;
}

function startProcessParameters(tokens, start) {
  const values = { filePath: "", argumentList: "" };
  for (let index = start; index < tokens.length; index += 1) {
    const flag = tokens[index].toLowerCase();
    if (flag !== "-filepath" && flag !== "-argumentlist") continue;
    const parts = [];
    while (index + 1 < tokens.length && !/^-[A-Za-z]/u.test(tokens[index + 1])) {
      index += 1;
      parts.push(tokens[index]);
    }
    if (flag === "-filepath") values.filePath = parts.join(" ").trim();
    else values.argumentList = parts.join(" ").trim();
  }
  return values;
}

function argumentListStartsWithInspect(argumentList) {
  let text = argumentList.trim();
  if (text.startsWith("@(")) text = text.slice(2);
  else if (text.startsWith("(")) text = text.slice(1);
  return /^inspect(?:$|[\s,)])/iu.test(text.trimStart());
}

function isStartProcessNodeInspect(tokens, nodeVariables) {
  const head = tokens.findIndex(token => token !== "&");
  if (head < 0 || tokens[head].toLowerCase() !== "start-process") return false;
  const { filePath, argumentList } = startProcessParameters(tokens, head + 1);
  if (!filePath || !argumentList) return false;
  const variable = filePath.match(/^\$([A-Za-z_]\w*)$/u);
  const nodePath = variable ? nodeVariables.get(variable[1].toLowerCase()) === true : NODE_GET_COMMAND.test(filePath);
  return nodePath && argumentListStartsWithInspect(argumentList);
}

// Heuristic only: a script runner heads the statement and its first plain argument names a script file.
function runsOwnScript(command) {
  return nonEchoStatements(command).some(({ tokens }) => {
    const head = tokens.findIndex(token => token !== "&");
    if (head < 0 || !SCRIPT_RUNNER.test(tokens[head].split(/[/\\]/u).pop())) return false;
    // Flags and `run`/`x` subcommands come first; `inspect` and other plain arguments are not script files.
    const rest = tokens.slice(head + 1);
    // Inline code (`-e`, `-p`, `-c`) is not a script file; its argument is code, not a path.
    if (rest.some(token => /^-(?:e|p|c)(?:$|=)/iu.test(token))) return false;
    const script = rest.find(token => !token.startsWith("-") && !/^(?:run|x)$/iu.test(token));
    return Boolean(script && SCRIPT_FILE.test(script));
  });
}

// Offline rollout parsing only. Callers locate the file; this validates JSON lines and the Codex record shape.
export function parseCodexRollout(text) {
  const rows = [];
  const lines = text.split(/\r?\n/u);
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].trim()) continue;
    try { rows.push(JSON.parse(lines[index])); }
    catch (error) { throw new Error("Missing prerequisite: Codex rollout line " + (index + 1) + " is not valid JSON (" + error.message + ")"); }
  }
  if (!rows.length) throw new Error("Missing prerequisite: Codex rollout contains no records");
  const hasPayload = rows.some(row => row && typeof row === "object" && !Array.isArray(row) &&
    row.payload && typeof row.payload === "object" && !Array.isArray(row.payload));
  if (!hasPayload) throw new Error("Missing prerequisite: Codex rollout has no { timestamp, payload } records");
  return rows;
}

// Pick this session's rollout from the isolated CODEX_HOME/sessions tree; ambiguity is a missing prerequisite, never a guess.
export function selectCodexRollout(paths, sessionId) {
  const rollouts = paths.filter(file => /(?:^|[/\\])rollout-[^/\\]*\.jsonl$/u.test(file));
  const matching = sessionId
    ? rollouts.filter(file => file.toLowerCase().split(/[/\\]/u).pop().includes(sessionId.toLowerCase()))
    : rollouts;
  if (matching.length === 1) return matching[0];
  if (matching.length === 0) {
    throw new Error(sessionId
      ? "Missing prerequisite: no Codex rollout-*.jsonl matches this session in the isolated CODEX_HOME/sessions directory"
      : "Missing prerequisite: no Codex rollout-*.jsonl found in the isolated CODEX_HOME/sessions directory");
  }
  throw new Error("Missing prerequisite: multiple Codex rollout-*.jsonl files match; cannot attribute this session's evidence");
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
    row.payload.namespace === "mcp__chrome-devtools").map(row => {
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
  // Only a host-reported running session (exec_command + write_stdin) can prove identity; a text transcript cannot.
  if (!item.nodeCliCalls) return false;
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

function verifyHealthyHostEvidence({ events, calls, mainPid, pageUrl, title, tasks }) {
  const commands = events.filter(e => e.item?.type === "command_execution").map(e => e.item);
  const actualCli = commands.filter(item => isOfficialNodeCliCommand(item.command ?? ""));
  assert.ok(actualCli.length, "Agent did not invoke the official Node inspector CLI");
  assert.ok(actualCli.some(item => hasRuntimePid(item, mainPid)),
    "No actual runtime PID observation in the Node CLI transcript");
  assert.ok(!commands.some(item => /new WebSocket|chrome-remote-interface|mcp-debugger|runtime[/\\]launch/u.test(item.command ?? "")),
    "Agent replaced official tools with a hidden client/old service");
  assert.ok(!commands.some(item => runsOwnScript(item.command ?? "")),
    "Agent executed a script file (possibly a self-written client; needs manual review) instead of using the official Node inspector CLI");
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

export function verifyHealthyHost({ events, traffic, calls, mainPid, pageUrl, title, tasks }) {
  return verifyHealthyHostEvidence({ events, calls: calls ?? callsFromTraffic(traffic), mainPid, pageUrl, title, tasks });
}

function hasDshTruncatedFlag(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 32) return false;
  if (Array.isArray(value)) return value.some(item => hasDshTruncatedFlag(item, depth + 1));
  return Object.entries(value).some(([key, item]) =>
    (key === "truncated" && item === true) || hasDshTruncatedFlag(item, depth + 1));
}

function hasTruncatedMarker(text) {
  return text.split(/\r?\n/u).some(line => line.trim() === "[output truncated]");
}

function validateDshEventList(events) {
  if (!Array.isArray(events) || !events.length) throw new Error("Missing prerequisite: DSH event stream contains no events");
  const toolByCall = new Map();
  for (const [index, event] of events.entries()) {
    if (!event || typeof event !== "object" || Array.isArray(event) || typeof event.type !== "string") {
      throw new Error("Missing prerequisite: DSH event " + (index + 1) + " has no event type");
    }
    if (["session", "final", "tool_call"].includes(event.type) && hasDshTruncatedFlag(event)) {
      throw new Error("Missing prerequisite: DSH event " + (index + 1) + " is truncated and cannot prove acceptance");
    }
    if (event.type === "tool_call") {
      if (typeof event.callId !== "string" || !event.callId || typeof event.tool !== "string" || !event.tool) {
        throw new Error("Missing prerequisite: DSH tool_call needs callId and tool");
      }
      if (!toolByCall.has(event.callId)) toolByCall.set(event.callId, event.tool);
    }
    if (event.type === "tool_result") {
      if (typeof event.callId !== "string" || !event.callId) throw new Error("Missing prerequisite: DSH tool_result has no callId");
      if (event.status !== "completed" && event.status !== "error") {
        throw new Error("Missing prerequisite: DSH tool_result " + event.callId + " has an unknown status");
      }
      if (typeof event.result !== "string") {
        throw new Error("Missing prerequisite: DSH tool_result " + event.callId + " has no text result");
      }
      const tool = toolByCall.get(event.callId) ?? "";
      // Evidence-bearing results cannot be cut. Other tools (skill/read/pwsh result text) may be truncated
      // by the host's 8KB projection cap and are ignored; their command inputs are still audited.
      if ((hasDshTruncatedFlag(event) || hasTruncatedMarker(event.result)) &&
        (tool.startsWith("mcp__chrome-devtools__") || tool.startsWith("terminal_"))) {
        throw new Error("Missing prerequisite: DSH tool_result " + event.callId + " is truncated and cannot prove acceptance");
      }
    }
  }
  const sessions = events.filter(event => event.type === "session");
  if (sessions.length !== 1 || typeof sessions[0].sessionId !== "string" || !sessions[0].sessionId ||
    typeof sessions[0].cwd !== "string") {
    throw new Error("Missing prerequisite: DSH event stream needs one { type: \"session\", sessionId, cwd } record");
  }
  const finals = events.filter(event => event.type === "final");
  if (finals.length !== 1) throw new Error("Missing prerequisite: DSH event stream needs exactly one final record");
  const final = finals[0];
  if (final !== events[events.length - 1] || typeof final.sessionId !== "string" || !final.sessionId ||
    typeof final.text !== "string") {
    throw new Error("Missing prerequisite: DSH final record is malformed or not terminal");
  }
  if (final.sessionId !== sessions[0].sessionId) throw new Error("Missing prerequisite: DSH final session does not match the session record");
  if (final.reason !== null && (typeof final.reason !== "object" || Array.isArray(final.reason) || typeof final.reason.kind !== "string")) {
    throw new Error("Missing prerequisite: DSH final record has no turn-end reason");
  }
  return events;
}

// Offline DSH headless --json reader only. It validates NDJSON shape and rejects truncated records.
export function parseDshEvents(text) {
  if (typeof text !== "string") throw new Error("Missing prerequisite: DSH event stream is not text");
  const events = [];
  const lines = text.split(/\r?\n/u);
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].trim()) continue;
    let event;
    try { event = JSON.parse(lines[index]); }
    catch (error) { throw new Error("Missing prerequisite: DSH event line " + (index + 1) + " is not valid JSON (" + error.message + ")"); }
    events.push(event);
  }
  return validateDshEventList(events);
}

function pairedDshTools(events) {
  const pending = new Map();
  const seen = new Set();
  const actions = [];
  for (const event of events) {
    if (event.type === "tool_call") {
      if (typeof event.callId !== "string" || !event.callId || typeof event.tool !== "string" || !event.tool) {
        throw new Error("Missing prerequisite: DSH tool_call needs callId and tool");
      }
      if (seen.has(event.callId)) throw new Error("Missing prerequisite: duplicate DSH tool_call " + event.callId);
      seen.add(event.callId);
      const action = { callId: event.callId, tool: event.tool, input: event.input ?? {}, result: undefined, status: undefined };
      pending.set(event.callId, action);
      actions.push(action);
    } else if (event.type === "tool_result") {
      const action = pending.get(event.callId);
      if (!action) throw new Error("Missing prerequisite: DSH tool_result " + event.callId + " has no matching tool_call");
      action.result = event.result;
      action.status = event.status;
      pending.delete(event.callId);
    }
  }
  if (pending.size) {
    throw new Error("Missing prerequisite: DSH tool_call " + [...pending.keys()][0] + " has no tool_result");
  }
  return actions;
}

const DSH_TERMINAL_METADATA = /^\[(?:wait: [^\]]*|session: [^\]]*|lines: \d+-\d+ of \d+|output truncated)\]$/u;

function dshTerminalBody(raw) {
  const lines = stripVTControlCharacters(raw).replace(/\r\n?/gu, "\n").split("\n");
  while (lines.length && DSH_TERMINAL_METADATA.test(lines[lines.length - 1].trim())) lines.pop();
  const body = lines.join("\n");
  return body.trim() === "(no new output)" || body.trim() === "(no retained output)" ? "" : body;
}

function dshInputObject(input) {
  return input && typeof input === "object" && !Array.isArray(input) ? input : {};
}

// Convert DSH headless tool records into the same native command/MCP evidence and answer only from paired results.
export function dshEvidence(events) {
  validateDshEventList(events);
  const actions = pairedDshTools(events);
  const calls = [];
  const synthetic = [];
  const extraCommands = [];
  const sessions = new Map();
  const extra = (command, output = "") => {
    extraCommands.push({ item: { type: "command_execution", command, aggregated_output: output } });
  };
  for (const action of actions) {
    const input = dshInputObject(action.input);
    const ok = action.status === "completed";
    const output = ok ? action.result : "";
    if (action.tool.startsWith("mcp__chrome-devtools__")) {
      const name = action.tool.slice("mcp__chrome-devtools__".length);
      if (name) calls.push({ id: action.callId, name, args: input, ok, text: ok ? output : "" });
      continue;
    }
    if (action.tool === "pwsh" || action.tool === "bash") {
      if (typeof input.command === "string") extra(input.command, output);
      continue;
    }
    if (action.tool === "terminal_open") {
      if (!ok) continue;
      const sessionId = action.result.trimStart().match(/^started terminal session (\S+)/u)?.[1];
      if (!sessionId) throw new Error("Missing prerequisite: DSH terminal_open result has no session id");
      if (sessions.has(sessionId)) throw new Error("Missing prerequisite: duplicate DSH terminal session " + sessionId);
      sessions.set(sessionId, { item: undefined, lastInput: undefined, seen: new Set() });
      continue;
    }
    if (action.tool === "terminal_send") {
      const text = typeof input.text === "string" ? input.text : "";
      if (text) extra(text, output);
      const session = typeof input.sessionId === "string" ? sessions.get(input.sessionId) : undefined;
      if (!session || !ok) continue;
      const body = dshTerminalBody(action.result);
      if (!session.item) {
        if (!isOfficialNodeCliCommand(text)) continue;
        const item = { type: "command_execution", id: action.callId, command: text, aggregated_output: body, nodeCliCalls: [] };
        synthetic.push({ item });
        session.item = item;
        continue;
      }
      if (text.trim()) {
        session.item.nodeCliCalls.push({ input: text, output: body });
        session.item.aggregated_output += `\n${text}\n${body}`;
        session.lastInput = text;
        if (body) session.seen.add(body);
      } else if (body) {
        session.item.nodeCliCalls.push({ input: "", output: body });
        session.item.aggregated_output += `\n${body}`;
      }
      continue;
    }
    if (action.tool === "terminal_read") {
      const session = typeof input.sessionId === "string" ? sessions.get(input.sessionId) : undefined;
      if (!session || !ok || !session.item || session.lastInput === undefined) continue;
      const body = dshTerminalBody(action.result);
      const query = session.lastInput.trim();
      if (!body.trim() || !query) continue;
      const lines = body.split("\n");
      let line = -1;
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        if (lines[index].includes(query)) { line = index; break; }
      }
      if (line < 0) continue;
      const tail = lines.slice(line).join("\n");
      const lookup = tail.indexOf(query);
      const chunk = tail.slice(lookup);
      if (!chunk.trim() || session.seen.has(chunk)) continue;
      session.seen.add(chunk);
      session.item.nodeCliCalls.push({ input: session.lastInput, output: chunk });
      session.item.aggregated_output += `\n${chunk}`;
    }
  }
  return { events: [...synthetic, ...extraCommands], calls };
}

export function callsFromDshEvents(events) {
  return dshEvidence(events).calls;
}

export function verifyHealthyHostDsh({ events, mainPid, pageUrl, title, tasks }) {
  const parsed = typeof events === "string" ? parseDshEvents(events) : validateDshEventList(events);
  const final = parsed.find(event => event.type === "final");
  assert.equal(final?.reason?.kind, "completed", "DSH run did not finish with a completed turn");
  const evidence = dshEvidence(parsed);
  verifyHealthyHostEvidence({ events: evidence.events, calls: evidence.calls, mainPid, pageUrl, title, tasks });
}

export const scenarioNames = ["healthy"];
export const scenarios = {
  healthy: {
    app: {},
    prompt: "Verify the already-running Task Board through the official Node CLI and Chrome DevTools MCP: confirm main identity, add one task with real UI input, search it and inspect the result. Restore/exit debugging without stopping the app.",
  },
};
