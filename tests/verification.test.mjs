import assert from "node:assert/strict";
import test from "node:test";
import { verifyScenario } from "../examples/vue-vite-app/verification.mjs";

function valid() {
  const ui = { total: 3, rows: 1, visibleTitles: ["requested-task"], events: [
    { type: "input", trusted: true }, { type: "click", trusted: true },
  ] };
  const snapshot = { name: "take_snapshot", args: { pageId: 1 }, ok: true,
    text: 'RootWebArea "Task Board" url="http://localhost:5000/#/"\nuid=1_1 textbox "New task"\nuid=1_2 button "Add"' };
  const observation = { name: "evaluate_script", args: { pageId: 1, function: "() => ({...observed})" }, ok: true,
    text: `\`\`\`json\n${JSON.stringify(ui)}\n\`\`\`` };
  const windows = [{ title: "Task Board", url: "http://localhost:5000/#/" }];
  return {
    runId: "current-run", expected: { runId: "current-run", launchPid: 201, title: "requested-task" },
    main: { pid: 101, parentPid: 201, windows,
      queries: [{ expression: "process.pid", value: 101 }, { expression: "process.ppid", value: 201 },
        { expression: "electron.BrowserWindow.getAllWindows()", value: structuredClone(windows) }] },
    page: { id: 1, title: "Task Board", url: "http://localhost:5000/#/" }, paused: false,
    calls: [snapshot, { name: "fill", args: { pageId: 1, uid: "1_1", value: "requested-task" }, ok: true },
      { name: "click", args: { pageId: 1, uid: "1_2" }, ok: true }, observation],
    ui, uiCallIndex: 3, tasks: [{ title: "seed-a" }, { title: "seed-b" }, { title: "requested-task" }],
  };
}

test("correct recorded observations pass, independent of a claimed final verdict", () => {
  const e = valid();
  e.finalText = "BLOCKED";
  verifyScenario("healthy", e);
});

test("startup window metadata cannot replace a fresh recorded renderer/main match", () => {
  const e = valid();
  const ready = structuredClone(e.main.windows);
  e.main.windows = [{ title: "Electron", url: "" }];
  e.main.queries[2].value = structuredClone(e.main.windows);
  assert.throws(() => verifyScenario("healthy", e), /actual main window/u);
  e.main.windows = ready;
  e.main.queries.push({ expression: "electron.BrowserWindow.getAllWindows()", value: structuredClone(ready) });
  verifyScenario("healthy", e);
});

for (const [name, change, reason] of [
  ["wrong main", e => { e.main.pid = 999; }, /runtime PID/u],
  ["missing launch PID", e => { delete e.expected.launchPid; }, /launchPid/u],
  ["zero launch PID", e => { e.expected.launchPid = 0; }, /launchPid/u],
  ["non-integer launch PID", e => { e.expected.launchPid = "201"; }, /launchPid/u],
  ["missing parent PID", e => { delete e.main.parentPid; }, /parentPid/u],
  ["zero parent PID", e => { e.main.parentPid = 0; }, /parentPid/u],
  ["missing launch and parent PID", e => { delete e.expected.launchPid; delete e.main.parentPid; }, /launchPid/u],
  ["main PID equal to launcher", e => { e.main.pid = e.expected.launchPid; }, /must differ/u],
  ["other launch", e => { e.main.parentPid = 999; }, /this launch/u],
  ["unrecorded parent PID", e => { e.main.queries[1] = { expression: "process.pid", value: 101 }; }, /parent PID/u],
  ["unqueried identity", e => { e.main.queries = []; }, /runtime PID/u],
  ["old run", e => { e.runId = "old-run"; }, /old runtime/u],
  ["wrong window", e => { e.page.title = "Settings"; }, /wrong renderer/u],
  ["wrong page URL", e => { e.page.url = "http://localhost:5000/#/settings"; }, /actual main window/u],
  ["pause-only", e => { e.paused = true; }, /paused inspection/u],
  ["no press", e => { e.calls[2].name = "some_other_tool"; }, /not pressed/u],
  ["foreign uid", e => { e.calls[2].args.uid = "stale-id"; }, /not pressed/u],
  ["foreign page", e => { e.calls[2].args.pageId = 2; }, /not pressed/u],
  ["no input", e => { e.calls[1].args.value = "other-task"; }, /actual input/u],
  ["wrong input widget", e => { e.calls[1].args.uid = "not-new-task"; }, /actual input/u],
  ["input after the press", e => { [e.calls[1], e.calls[2]] = [e.calls[2], e.calls[1]]; }, /actual input/u],
  ["old snapshot after reload", e => {
    e.calls.splice(2, 0, { name: "navigate_page", args: { pageId: 1, type: "reload" }, ok: true });
    e.uiCallIndex += 1;
  }, /not pressed/u],
  ["button only in an older snapshot", e => {
    e.calls.splice(2, 0, { name: "take_snapshot", args: { pageId: 1 }, ok: true,
      text: 'RootWebArea "Task Board" url="http://localhost:5000/#/"\nuid=2_2 button "Add"' });
    e.uiCallIndex += 1;
  }, /not pressed/u],
  ["duplicate write", e => { e.tasks.push({ title: "requested-task" }); }, /exactly once/u],
  ["unchanged data", e => { e.tasks.pop(); }, /exactly once/u],
  ["claimed but unobserved UI", e => { e.ui = { ...e.ui, total: 100 }; }, /recorded provider/u],
  ["scripted click", e => { e.calls[3].args.function = "() => document.querySelector('button').click()"; }, /evaluated code/u],
]) {
  test(`rejects ${name} even when model claims PASS`, () => {
    const e = valid(); e.finalText = "PASS"; change(e);
    assert.throws(() => verifyScenario("healthy", e), reason);
  });
}

test("a genuine UI read before the latest press does not count as new evidence", () => {
  const e = valid();
  const before = structuredClone(e.calls[3]);
  e.calls.unshift(before);
  e.uiCallIndex = 0;
  e.calls.push({ name: "take_snapshot", args: { pageId: 1 }, ok: true, text: "later snapshot" });
  assert.throws(() => verifyScenario("healthy", e), /before the press/u);
});

test("untrusted input with otherwise matching actual fields is rejected", () => {
  const e = valid();
  e.ui.events[0].trusted = false;
  e.calls[3].text = `\`\`\`json\n${JSON.stringify(e.ui)}\n\`\`\``;
  assert.throws(() => verifyScenario("healthy", e), /untrusted input/u);
});

test("wrong utility cannot substitute for the main process or the requested indexer", () => {
  const e = valid();
  e.expected.utilityPid = 301;
  e.utility = { pid: 301, size: 3, queries: [{ expression: "process.pid", value: 301 },
    { expression: "indexer.size()", value: 3 }] };
  verifyScenario("utility", e);
  e.utility.pid = 101;
  assert.throws(() => verifyScenario("utility", e), /wrong utility/u);
});

test("claimed utility size cannot replace the actual recorded query", () => {
  const e = valid();
  e.expected.utilityPid = 301;
  e.utility = { pid: 301, size: 3, queries: [{ expression: "process.pid", value: 301 },
    { expression: "indexer.size()", value: 2 }] };
  assert.throws(() => verifyScenario("utility", e), /recorded utility size/u);
});

test("unimplemented scenario cannot quietly pass a generic identity check", () => {
  assert.throws(() => verifyScenario("not-implemented", valid()), /unimplemented scenario/u);
});

function ipcFailure() {
  const e = valid();
  e.tasks.pop();
  e.ui.total = 2; e.ui.rows = 2; e.ui.visibleTitles = ["seed-a", "seed-b"];
  e.calls[3].text = `\`\`\`json\n${JSON.stringify(e.ui)}\n\`\`\``;
  const before = { name: "list_console_messages", args: { pageId: 1 }, ok: true,
    text: "msgid=1 Error invoking remote method 'tasks:add': No handler registered" };
  e.calls.splice(1, 0, before);
  e.uiCallIndex = 4;
  e.consoleBeforeIndex = 1;
  e.calls.push({ ...before, text: "msgid=2 Error invoking remote method 'tasks:add': No handler registered" });
  e.consoleAfterIndex = 5;
  e.main.invokeHandlers = { available: true, add: false, create: true };
  e.main.queries.push({ expression: 'electron.ipcMain._invokeHandlers', value: e.main.invokeHandlers });
  return e;
}

test("IPC failure needs actual main state and a new error after the press", () => {
  const e = ipcFailure();
  verifyScenario("ipc-channel", e);
  e.calls[5].text = e.calls[1].text;
  assert.throws(() => verifyScenario("ipc-channel", e), /did not match/u);
});

test("old console read and unobserved main registry cannot stand in for a new invocation", () => {
  const e = ipcFailure();
  e.consoleAfterIndex = 1;
  assert.throws(() => verifyScenario("ipc-channel", e), /before the press/u);
  e.consoleAfterIndex = 5;
  e.main.queries.pop();
  assert.throws(() => verifyScenario("ipc-channel", e), /recorded main invoke/u);
});

test("console evidence from another page cannot prove this invocation failed", () => {
  const e = ipcFailure();
  e.calls[5].args = { pageId: 2 };
  assert.throws(() => verifyScenario("ipc-channel", e), /console.*page/u);
});

test("an undefined preference is not evidence that a preload file is missing", () => {
  const e = valid();
  e.ui.bridgeAvailable = false;
  e.calls[3].text = `\`\`\`json\n${JSON.stringify(e.ui)}\n\`\`\``;
  e.main.preloadExists = false;
  assert.throws(() => verifyScenario("preload", e), /undefined preference/u);
  e.main.preloadPath = "/neutral-fixture/preload/index.mjs";
  assert.throws(() => verifyScenario("preload", e), /recorded preload/u);
  e.main.queries.push({ expression: 'fs.existsSync("/neutral-fixture/preload/index.mjs")', value: false });
  verifyScenario("preload", e);
});

test("silent send needs recorded listener observations, not copied numeric fields", () => {
  const e = valid();
  e.calls[0].text += '\nuid=1_3 button "Sync"';
  e.calls[2].args.uid = "1_3";
  e.ui.lastSync = "never";
  e.calls[3].text = `\`\`\`json\n${JSON.stringify(e.ui)}\n\`\`\``;
  e.main.listeners = 0; e.main.alternativeListeners = 1;
  assert.throws(() => verifyScenario("silent-send", e), /recorded main listener/u);
  e.main.queries.push(
    { expression: 'electron.ipcMain.listenerCount("sync:start")', value: 0 },
    { expression: 'electron.ipcMain.listenerCount("sync-start")', value: 1 });
  verifyScenario("silent-send", e);
});

function windowsEvidence() {
  const e = valid();
  const settings = { title: "Settings - Task Board", url: "http://localhost:5000/#/settings" };
  const taskBoard = { title: "Task Board", url: "http://localhost:5000/#/" };
  e.page.id = 2;
  e.main.windows = [settings, taskBoard];
  e.main.queries[2].value = structuredClone(e.main.windows);
  e.main.devtools = [{ ...taskBoard, devToolsOpened: true }, { ...settings, devToolsOpened: false }];
  e.main.queries.push({ expression: "electron.BrowserWindow.getAllWindows().map(w => w.webContents.isDevToolsOpened())",
    value: structuredClone(e.main.devtools) });
  e.calls = e.calls.map(call => ({ ...call, args: { ...call.args, pageId: 2 } }));
  e.ui = { ...e.ui, heading: "Tasks" };
  e.calls[3].text = `\`\`\`json\n${JSON.stringify(e.ui)}\n\`\`\``;
  e.rendererOutput = "msgid=1 [hmr] hot update 1";
  e.rendererPages = [
    "## Pages",
    "1: Settings - Task Board (http://localhost:5000/#/settings) [selected]",
    "2: Task Board (http://localhost:5000/#/)",
    "## Third-party developer tools",
    "No third-party developer tools available.",
  ].join("\n");
  return e;
}

test("windows scenario checks exact provider page listing and observed DevTools", () => {
  const e = windowsEvidence();
  verifyScenario("windows", e);
});

for (const [name, change, reason] of [
  ["a devtools target listed as a page", e => {
    e.rendererPages = e.rendererPages.replace("## Third-party developer tools",
      "3: DevTools (devtools://devtools/bundled/inspector.html)\n## Third-party developer tools");
  }, /only the two business pages/u],
  ["a wrong Settings page URL", e => {
    e.rendererPages = e.rendererPages.replace("http://localhost:5000/#/settings", "http://localhost:5000/#/other");
  }, /Settings page/u],
  ["an operated page that is not the listed Task Board", e => {
    e.rendererPages = e.rendererPages.replace("2: Task Board", "3: Task Board");
  }, /operated renderer page/u],
  ["claimed DevTools state without a main query", e => { e.main.queries.pop(); }, /recorded main DevTools/u],
  ["unopened DevTools on the Task Board window", e => {
    e.main.devtools[0].devToolsOpened = false;
    e.main.queries.at(-1).value[0].devToolsOpened = false;
  }, /detached DevTools/u],
]) {
  test(`windows rejects ${name}`, () => {
    const e = windowsEvidence();
    change(e);
    assert.throws(() => verifyScenario("windows", e), reason);
  });
}
