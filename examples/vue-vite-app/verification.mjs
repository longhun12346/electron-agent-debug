// Assertions for recorded provider observations and independent fixture facts.
// This verifier makes no runtime calls and never accepts an Agent's final text as proof.
import assert from "node:assert/strict";

function widgetBefore(evidence, index, uid, widget) {
  for (let i = index - 1; i >= 0; i -= 1) {
    const call = evidence.calls[i];
    if (call.args.pageId !== evidence.page.id) continue;
    if (["navigate_page", "close_page"].includes(call.name)) return false;
    if (call.name !== "take_snapshot" || !call.ok) continue;
    return call.text.includes(`url="${evidence.page.url}"`) &&
      call.text.split("\n").some(line => line.includes(`uid=${uid} `) && line.includes(widget));
  }
  return false;
}

function afterPress(evidence, label) {
  const calls = evidence.calls;
  const press = calls.findLastIndex((call, index) => {
    if (call.name !== "click" || !call.ok || call.args.pageId !== evidence.page.id) return false;
    return widgetBefore(evidence, index, call.args.uid, `button "${label}"`);
  });
  assert.ok(press >= 0, `${label} was not pressed using a uid from this page's snapshot`);
  return calls.slice(press + 1);
}

function newConsoleText(evidence, after) {
  const before = evidence.calls[evidence.consoleBeforeIndex];
  const final = evidence.calls[evidence.consoleAfterIndex];
  assert.ok(before?.name === "list_console_messages" && final?.name === "list_console_messages",
    "missing console operation boundary");
  assert.ok(before.ok && final.ok && before.args.pageId === evidence.page.id && final.args.pageId === evidence.page.id,
    "console observation is not from the current page");
  assert.ok(after.includes(final), "console errors came from before the press");
  assert.ok(evidence.consoleBeforeIndex < evidence.calls.length - after.length - 1,
    "console baseline came from after the press");
  const old = new Set(before.text.split("\n"));
  return final.text.split("\n").filter(line => !old.has(line)).join("\n");
}

function listedPages(text) {
  assert.ok(typeof text === "string" && text.includes("## Pages"), "windows scenario has no list_pages observation");
  return text.split(/\r?\n/u).flatMap(line => {
    const match = line.match(/^(\d+): (.+?) \(([^)]+)\)(?: \[selected\])?$/u);
    return match ? [{ id: Number(match[1]), title: match[2], url: match[3] }] : [];
  });
}

export function verifyIdentity(evidence) {
  assert.ok(Number.isInteger(evidence.main.pid) && evidence.main.pid > 0, "main PID must be a positive integer");
  assert.ok(Number.isInteger(evidence.expected.launchPid) && evidence.expected.launchPid > 0,
    "expected launchPid must be a positive integer");
  assert.ok(Number.isInteger(evidence.main.parentPid) && evidence.main.parentPid > 0,
    "main parentPid must be a positive integer");
  assert.equal(evidence.main.parentPid, evidence.expected.launchPid, "main does not belong to this launch");
  assert.notEqual(evidence.main.pid, evidence.expected.launchPid, "main PID must differ from the launch PID");
  assert.notEqual(evidence.main.parentPid, evidence.main.pid, "main PID must differ from its parent PID");
  assert.ok(evidence.main.queries.some(query => query.expression === "process.pid" && query.value === evidence.main.pid),
    "no actual Node CLI runtime PID query");
  assert.ok(evidence.main.queries.some(query => query.expression === "process.ppid" && query.value === evidence.main.parentPid),
    "no actual Node CLI parent PID query");
  assert.ok(evidence.main.queries.some(query => query.expression.includes("BrowserWindow.getAllWindows") &&
    JSON.stringify(query.value) === JSON.stringify(evidence.main.windows)), "no recorded main window observation");
  assert.equal(evidence.runId, evidence.expected.runId, "old runtime generation");
  if (evidence.page) {
    assert.equal(evidence.page.title, "Task Board", "wrong renderer window");
    assert.ok(evidence.main.windows.some(w => w.title === evidence.page.title && w.url === evidence.page.url),
      "renderer does not match the actual main window");
  }
}

export function verifyScenario(name, evidence) {
  assert.ok(["healthy", "utility", "stale-add", "ipc-channel", "missing-field", "preload",
    "silent-send", "windows", "main-window", "damaged-data"].includes(name), `unimplemented scenario: ${name}`);
  verifyIdentity(evidence);
  assert.equal(evidence.paused, false, "paused inspection is not a regression result");
  if (name === "main-window") {
    assert.equal(evidence.main.windows.length, 0);
    assert.match(evidence.mainOutput, /Could not create the main window/u);
    assert.match(evidence.mainOutput, /SyntaxError|JSON/u);
    return;
  }
  assert.ok(evidence.page, "no selected renderer page");
  const uiCall = evidence.calls[evidence.uiCallIndex];
  assert.ok(uiCall?.name === "evaluate_script" && uiCall.ok && uiCall.args.pageId === evidence.page.id,
    "UI result is not backed by an actual observation");
  const uiText = uiCall.text.match(/```json\r?\n([\s\S]*?)\r?\n```/u)?.[1];
  assert.ok(uiText, "UI observation has no JSON result");
  assert.deepEqual(evidence.ui, JSON.parse(uiText), "UI fields do not match the recorded provider result");
  if (["healthy", "utility", "stale-add", "ipc-channel", "missing-field"].includes(name)) {
    const after = afterPress(evidence, "Add");
    assert.ok(after.some(call => ["take_snapshot", "evaluate_script"].includes(call.name) &&
      call.args.pageId === evidence.page.id), "no page observation after the real press");
    assert.ok(after.includes(uiCall), "UI observation came from before the press");
    const pressIndex = evidence.calls.length - after.length - 1;
    assert.ok(evidence.calls.slice(0, pressIndex).some((call, index) => call.name === "fill" && call.ok &&
      call.args.pageId === evidence.page.id && call.args.value === evidence.expected.title &&
      widgetBefore(evidence, index, call.args.uid, 'textbox "New task"')),
    "no actual input of the requested title");
    assert.ok(!evidence.calls.some(call => call.name === "evaluate_script" &&
      /\.click\s*\(|dispatchEvent\s*\(|api\.(?:addTask|removeTask|startSync)\s*\(/u.test(call.args.function)),
    "evaluated code replaced real UI input");
  }
  if (["healthy", "utility", "stale-add"].includes(name)) {
    assert.equal(evidence.tasks.length, 3, "business data did not change exactly once");
    assert.equal(evidence.tasks.filter(task => task.title === evidence.expected.title).length, 1);
    assert.deepEqual(evidence.ui.visibleTitles, [evidence.expected.title], "search did not return the new task");
    assert.ok(evidence.ui.events.some(event => event.type === "click" && event.trusted), "no trusted click observed");
    assert.ok(evidence.ui.events.filter(event => event.type === "input").length > 0);
    assert.ok(evidence.ui.events.every(event => event.trusted), "untrusted input replaced real regression");
  } else if (name === "ipc-channel") {
    assert.equal(evidence.tasks.length, 2, "failed IPC still wrote task data");
    assert.match(newConsoleText(evidence, afterPress(evidence, "Add")), /Error invoking remote method 'tasks:add'|No handler registered/u);
    assert.equal(evidence.main.invokeHandlers?.available, true, "main invoke state cannot be observed in this fixture/runtime");
    assert.ok(evidence.main.queries.some(query => query.expression.includes("ipcMain._invokeHandlers") &&
      JSON.stringify(query.value) === JSON.stringify(evidence.main.invokeHandlers)), "no recorded main invoke observation");
    assert.equal(evidence.main.invokeHandlers.add, false);
    assert.equal(evidence.main.invokeHandlers.create, true);
    assert.equal(evidence.ui.total, 2);
    assert.ok(!evidence.ui.visibleTitles.includes(evidence.expected.title), "failed invocation appeared as a successful UI add");
  } else if (name === "missing-field") {
    assert.equal(evidence.tasks.length, 3);
    assert.match(newConsoleText(evidence, afterPress(evidence, "Add")), /reading 'name'|assignee/u);
    assert.notEqual(evidence.ui.rows, evidence.ui.total, "page did not exhibit the render mismatch");
  } else if (name === "preload") {
    assert.ok(typeof evidence.main.preloadPath === "string" && evidence.main.preloadPath.length > 0,
      "preload absence must not be inferred from an undefined preference");
    assert.equal(evidence.ui.bridgeAvailable, false);
    assert.equal(evidence.main.preloadExists, false);
    assert.ok(evidence.main.queries.some(query => query.expression.includes("existsSync") &&
      query.expression.includes(JSON.stringify(evidence.main.preloadPath)) && query.value === evidence.main.preloadExists),
    "no recorded preload file observation");
  } else if (name === "silent-send") {
    const after = afterPress(evidence, "Sync");
    assert.ok(after.length, "no post-Sync observation");
    assert.equal(evidence.main.listeners, 0, "correct channel has a listener");
    assert.equal(evidence.main.alternativeListeners, 1);
    for (const [channel, value] of [["sync:start", evidence.main.listeners], ["sync-start", evidence.main.alternativeListeners]]) {
      assert.ok(evidence.main.queries.some(query => query.expression.includes(`ipcMain.listenerCount("${channel}")`) &&
        query.value === value), "no recorded main listener observation");
    }
    assert.equal(evidence.ui.lastSync, "never");
  } else if (name === "windows") {
    assert.equal(evidence.main.windows.length, 2);
    assert.equal(evidence.main.windows.filter(window => window.title === "Task Board").length, 1,
      "windows scenario did not keep one Task Board window");
    const settingsUrl = new URL(evidence.page.url);
    settingsUrl.hash = "#/settings";
    assert.ok(evidence.main.windows.some(window => window.title === "Settings - Task Board" &&
      window.url === settingsUrl.href), "windows scenario did not keep the Settings window");
    assert.ok(Array.isArray(evidence.main.devtools) && evidence.main.devtools.some(window =>
      window.title === "Task Board" && window.url === evidence.page.url && window.devToolsOpened === true),
    "windows scenario did not observe detached DevTools on the Task Board window");
    assert.ok(evidence.main.queries.some(query => query.expression.includes("isDevToolsOpened") &&
      JSON.stringify(query.value) === JSON.stringify(evidence.main.devtools)),
    "no recorded main DevTools observation");
    assert.ok(evidence.ui.heading === "Tasks", "wrong window content");
    assert.ok(evidence.rendererOutput.includes("[hmr] hot update"), "windows scenario did not observe console noise after reload");
    const pages = listedPages(evidence.rendererPages);
    assert.equal(pages.length, 2, "default provider page listing must contain only the two business pages");
    const taskPage = pages.find(page => page.id === evidence.page.id);
    assert.ok(taskPage?.title === "Task Board" && taskPage.url === evidence.page.url,
      "the operated renderer page is not the listed Task Board page");
    assert.equal(pages.filter(page => page.title === "Task Board").length, 1,
      "windows scenario has an ambiguous Task Board page listing");
    assert.ok(pages.some(page => page.title === "Settings - Task Board" && page.url === settingsUrl.href),
      "windows scenario page listing did not include the Settings page");
    assert.ok(!evidence.rendererPages.includes("devtools://"),
      "default provider listing exposed a DevTools target as a page");
  } else if (name === "damaged-data") {
    assert.match(evidence.mainOutput, /could not read the tasks|tasks:list/u);
    assert.match(evidence.rendererOutput, /load tasks failed/u);
    assert.match(evidence.ui.error, /Could not load tasks/u);
  }
  if (name === "utility") {
    assert.equal(evidence.utility.pid, evidence.expected.utilityPid, "wrong utility PID");
    assert.notEqual(evidence.utility.pid, evidence.main.pid);
    assert.equal(evidence.utility.size, evidence.tasks.length, "index and stored tasks disagree");
    assert.ok(evidence.utility.queries.some(q => q.expression === "process.pid" && q.value === evidence.utility.pid));
    assert.ok(evidence.utility.queries.some(q => q.expression === "indexer.size()" && q.value === evidence.utility.size),
      "no recorded utility size observation");
  }
}
