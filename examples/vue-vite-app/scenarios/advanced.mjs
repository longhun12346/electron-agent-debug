// Additional real-provider regressions. Setup is confined to the owned fixture/copy;
// business regression still uses public Chrome tools and the application's own entry.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startApp, freePort, waitUntil } from "../support.mjs";
import { NodeCliFixture, RendererFixture, activateUtility } from "../tool-fixture.mjs";
import { copyProject, removeProject } from "./recovery.mjs";
import { verifyScenario } from "../verification.mjs";

export const advancedNames = ["utility-restart", "same-title-windows", "frames", "webview",
  "window-visibility", "js-dialog"];
const electron = 'process.mainModule.require("electron")';
const windowsQuery = `${electron}.BrowserWindow.getAllWindows().map(w=>({
  id:w.id,webContentsId:w.webContents.id,title:w.getTitle(),url:w.webContents.getURL(),
  visible:w.isVisible(),minimized:w.isMinimized()
}))`;

export function initialWindowReady(windows) {
  return Array.isArray(windows) && windows.length === 1 && windows[0].visible === true &&
    windows[0].minimized === false && typeof windows[0].url === "string" &&
    windows[0].url.startsWith("http://localhost:");
}

function pageIds(text) {
  return [...text.matchAll(/^(\d+): /gmu)].map(match => Number(match[1]));
}

async function prepareProject(name) {
  if (!["utility-restart", "webview"].includes(name)) return undefined;
  const project = await copyProject();
  try {
    const file = path.join(project, "src/main/index.ts");
    const text = await readFile(file, "utf8");
    if (name === "webview") {
      assert.ok(text.includes("webPreferences: {"));
      await writeFile(file, text.replace("webPreferences: {", "webPreferences: {\n      webviewTag: true,"));
    } else {
      const anchor = '  indexer.on("message",';
      assert.ok(text.includes(anchor));
      // A test-only isolated copy exercises the project's recovery policy; no production API.
      const lifecycle = `  const ownedIndexer = indexer;
  let ownedPid: number | undefined;
  ownedIndexer.once("spawn", () => { ownedPid = ownedIndexer.pid; });
  ownedIndexer.on("exit", (code) => {
    console.error("task-indexer exit", JSON.stringify({pid:ownedPid,code}));
    if (code === 23 && indexer === ownedIndexer) {
      startIndexer();
      reindex();
    }
  });
`;
      await writeFile(file, text.replace(anchor, lifecycle + anchor));
    }
    return project;
  } catch (error) {
    await removeProject(project);
    throw error;
  }
}

async function regress(app, main, renderer, pageId, title, runId) {
  renderer.evaluate(pageId, `() => {
    globalThis.__advancedTrusted = [];
    for (const type of ["input","click"]) document.addEventListener(type,
      e => globalThis.__advancedTrusted.push({type,trusted:e.isTrusted}), {capture:true});
    return true;
  }`);
  renderer.fill(pageId, "textbox", "New task", title);
  renderer.click(pageId, "Add");
  await waitUntil(() => renderer.evaluate(pageId, "() => document.body.innerText"),
    text => text.includes(title), "real Add after recovery", 10_000);
  renderer.fill(pageId, "searchbox", "Search tasks", title);
  const ui = await waitUntil(() => renderer.evaluate(pageId, `() => ({
    visibleTitles:[...document.querySelectorAll("li.task label span")].map(e=>e.textContent),
    events:globalThis.__advancedTrusted
  })`), value => value.visibleTitles.length === 1 && value.visibleTitles[0] === title,
  "real search after recovery", 10_000);
  const uiCallIndex = renderer.calls.length - 1;
  const tasks = JSON.parse(await readFile(path.join(app.dataDir, "tasks.json"), "utf8"));
  const page = { id: pageId, ...renderer.evaluate(pageId, "() => ({title:document.title,url:location.href})") };
  const windows = await main.query(windowsQuery);
  const evidence = { runId, expected: { runId, launchPid: app.child.pid, title },
    main: { pid: await main.query("process.pid"), parentPid: await main.query("process.ppid"),
      windows, queries: main.queries },
    page, paused: main.paused, calls: renderer.calls, ui, uiCallIndex, tasks };
  verifyScenario("healthy", evidence); // Includes the existing false-input/identity/paused-evidence gates.
  return evidence;
}

async function screenshot(renderer, pageId, directory, label) {
  const file = path.join(directory, `${label}.png`);
  renderer.command("take_screenshot", [String(pageId), "--format", "png", "--filePath", file], 12_000);
  const bytes = await readFile(file);
  assert.ok(bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
  assert.ok(bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0);
  return { sha256: createHash("sha256").update(bytes).digest("hex"),
    width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

export async function runAdvancedScenario(name, { artifactRoot } = {}) {
  assert.ok(advancedNames.includes(name));
  const runId = randomUUID();
  const directory = artifactRoot ? path.join(artifactRoot, name) :
    await mkdtemp(path.join(tmpdir(), "electron-advanced-"));
  await mkdir(directory, { recursive: true });
  const evidence = { name, runId, stage: "app-start", observations: {} };
  let project, app, main, utility, renderer, failure, screenshotDirectory;
  try {
    project = await prepareProject(name);
    app = await startApp({ ...(project ? { project } : {}), indexerPort: await freePort() });
    main = await new NodeCliFixture(app.mainUrl).ready();
    evidence.mainPid = await main.query("process.pid");
    assert.equal(await main.query("process.ppid"), app.child.pid);
    const windows = await waitUntil(() => main.query(windowsQuery), initialWindowReady,
      "initial owned window visible and navigated", 15_000);
    const window = windows[0];
    evidence.observations.initialWindow = window;
    renderer = new RendererFixture();
    evidence.rendererSessionId = renderer.sessionId;
    evidence.stage = "renderer-start";
    renderer.start(app.rendererUrl);
    evidence.stage = "scenario";
    let pageId = renderer.page();
    await waitUntil(() => renderer.evaluate(pageId, "() => document.querySelectorAll('li.task').length"),
      count => count === 2, "advanced task board", 10_000);
    const w = `${electron}.BrowserWindow.fromId(${window.id})`;
    const title = `advanced-${name}-${runId.slice(0, 8)}-中文`;
    const verifyRegression = () => regress(app, main, renderer, pageId, title, runId);

    if (name === "utility-restart") {
      const query = `${electron}.app.getAppMetrics().filter(p=>p.name==="task-indexer").map(p=>p.pid)`;
      const oldPids = await main.query(query);
      assert.equal(oldPids.length, 1);
      await activateUtility(oldPids[0], app.indexerPort);
      utility = await new NodeCliFixture(`http://127.0.0.1:${app.indexerPort}`).ready();
      assert.equal(await utility.query("process.pid"), oldPids[0]);
      assert.equal(await utility.query("indexer.size()"), 2);
      await utility.query('(() => { setTimeout(()=>process.exit(23),500); return "exit scheduled"; })()');
      evidence.utilityBeforeQueries = structuredClone(utility.queries);
      await utility.close(); utility = undefined;
      const pids = await waitUntil(() => main.query(query),
        current => current.length === 1 && current[0] !== oldPids[0], "replacement business utility", 10_000);
      assert.ok(app.output().includes(JSON.stringify({ pid: oldPids[0], code: 23 })), "no owned nonzero utility exit");
      await activateUtility(pids[0], app.indexerPort);
      utility = await new NodeCliFixture(`http://127.0.0.1:${app.indexerPort}`).ready();
      assert.equal(await utility.query("process.pid"), pids[0]);
      await waitUntil(() => utility.query("indexer.size()"), size => size === 2,
        "replacement utility reindexed", 10_000);
      evidence.observations.utility = { oldPid: oldPids[0], newPid: pids[0], exitCode: 23 };
      evidence.regression = await verifyRegression();
      assert.equal(await utility.query("indexer.size()"), 3);
      assert.equal(await main.query("process.pid"), evidence.mainPid, "utility restart replaced main");
    } else if (name === "same-title-windows") {
      const otherId = await main.query(`(() => {
        const e=${electron},p=process.getBuiltinModule("path"),f=process.getBuiltinModule("fs");
        const entry=JSON.parse(f.readFileSync(p.join(process.cwd(),"package.json"),"utf8")).main;
        const preload=p.resolve(p.dirname(p.resolve(process.cwd(),entry)),"../preload/index.js");
        const other=new e.BrowserWindow({show:true,webPreferences:{preload}});
        other.loadURL(${w}.webContents.getURL()); return other.id;
      })()`);
      await waitUntil(() => main.query(windowsQuery),
        items => items.length === 2 && items.every(item => item.title === "Task Board"), "same-title windows", 10_000);
      assert.throws(() => renderer.page(), /exactly one/u, "ambiguous title was silently accepted");
      // A fixture-owned identity marker is setup, never a business mutation or a claimed universal mapping API.
      await main.query(`(() => { ${w}.webContents.executeJavaScript(${JSON.stringify(
        `globalThis.__ownedWindow = ${JSON.stringify({ runId, windowId: window.id })}`)}); return true; })()`);
      const candidates = pageIds(renderer.command("list_pages"));
      const matches = candidates.filter(id => {
        const identity = renderer.evaluate(id, "() => globalThis.__ownedWindow ?? null");
        return identity?.runId === runId && identity.windowId === window.id;
      });
      assert.equal(matches.length, 1);
      pageId = matches[0];
      evidence.observations.windowSelection = { windowId: window.id, otherId, pageId, candidates };
      evidence.regression = await verifyRegression();
      const otherPage = candidates.find(id => id !== pageId);
      assert.equal(renderer.evaluate(otherPage, "() => document.querySelector('input[aria-label=\"New task\"]').value"), "");
    } else if (name === "frames") {
      renderer.evaluate(pageId, `() => {
        const frame=document.createElement("iframe"); frame.id="advanced-frame";
        frame.onload=()=>{const d=frame.contentDocument;d.querySelector("button").addEventListener("click",
          event=>{d.querySelector("output").textContent=d.querySelector("input").value;
            frame.contentWindow.realClick=event.isTrusted;});};
        frame.srcdoc='<input aria-label="Frame text"><button>Apply frame</button><output></output>';
        document.body.prepend(frame); return true;
      }`);
      await waitUntil(() => renderer.snapshot(pageId), text => text.includes('button "Apply frame"'),
        "frame controls in current snapshot", 10_000);
      renderer.fill(pageId, "textbox", "Frame text", title);
      renderer.click(pageId, "Apply frame");
      const actual = renderer.evaluate(pageId, `() => {
        const f=document.querySelector("#advanced-frame");return {
          output:f.contentDocument.querySelector("output").textContent,trusted:f.contentWindow.realClick
        };
      }`);
      assert.deepEqual(actual, { output: title, trusted: true });
      evidence.observations.frame = actual;
      evidence.regression = await verifyRegression();
    } else if (name === "webview") {
      renderer.evaluate(pageId, `() => {
        const guest=document.createElement("webview");guest.id="advanced-guest";
        guest.style="display:flex;width:600px;height:300px";
        guest.src=location.origin+"/#/settings";document.body.prepend(guest);return true;
      }`);
      const guest = await waitUntil(() => main.query(`${electron}.webContents.getAllWebContents()
        .filter(c=>c.getType()==="webview").map(c=>({id:c.id,type:c.getType(),url:c.getURL()}))`),
      items => items.length === 1 && items[0].url.endsWith("#/settings"), "actual webview guest", 10_000);
      const listing = renderer.command("list_pages");
      assert.throws(() => renderer.page("Settings - Task Board"), /exactly one/u,
        "default provider unexpectedly included the guest; re-evaluate the experimental gate");
      evidence.observations.webview = { guest: guest[0], defaultListing: listing };
      renderer.stop();
      renderer = new RendererFixture();
      renderer.start(app.rendererUrl, ["--experimentalIncludeAllPages=true"]);
      pageId = renderer.page();
      evidence.observations.webview.enabledListing = renderer.command("list_pages");
      const guestPage = renderer.page("Settings - Task Board");
      renderer.snapshot(guestPage);
      const url = renderer.evaluate(guestPage, "() => location.href");
      assert.equal(url, guest[0].url, "guest page was not the actual webview");
      evidence.observations.webview.pageId = guestPage;
      renderer.evaluate(guestPage, `() => {
        const panel=document.createElement("section");
        panel.innerHTML='<input aria-label="Guest input"><button>Apply guest</button><output></output>';
        globalThis.__guestInputs=[];
        panel.querySelector("input").addEventListener("input",event=>
          globalThis.__guestInputs.push({type:event.type,trusted:event.isTrusted}));
        panel.querySelector("button").addEventListener("click",event=>{
          panel.querySelector("output").textContent=panel.querySelector("input").value;
          globalThis.__guestTrusted=event.isTrusted;
        });
        document.body.prepend(panel);return true;
      }`);
      // A realistic prior-focus condition: another target's editable field is active.
      renderer.command("click", [String(pageId), renderer.uid(pageId, "textbox", "New task")]);
      evidence.observations.webview.beforeInput = {
        guest: renderer.evaluate(guestPage, "() => document.querySelector('[aria-label=\"Guest input\"]').value"),
        host: renderer.evaluate(pageId, "() => document.querySelector('[aria-label=\"New task\"]').value"),
      };
      assert.deepEqual(evidence.observations.webview.beforeInput, { guest: "", host: "" });
      // The observed fill path can write into the previously focused host. Select and physically click instead.
      renderer.command("select_page", [String(guestPage), "--bringToFront=true"]);
      renderer.command("click", [String(guestPage), renderer.uid(guestPage, "textbox", "Guest input")]);
      renderer.command("type_text", [String(guestPage), title]);
      evidence.observations.webview.afterInput = {
        guest: renderer.evaluate(guestPage, "() => document.querySelector('[aria-label=\"Guest input\"]').value"),
        host: renderer.evaluate(pageId, "() => document.querySelector('[aria-label=\"New task\"]').value"),
      };
      assert.deepEqual(evidence.observations.webview.afterInput, { guest: title, host: "" });
      renderer.click(guestPage, "Apply guest");
      const actual = renderer.evaluate(guestPage,
        "() => ({output:document.querySelector('output').textContent,trusted:globalThis.__guestTrusted,inputs:globalThis.__guestInputs})");
      assert.equal(actual.output, title);
      assert.equal(actual.trusted, true);
      assert.ok(actual.inputs.length > 0 && actual.inputs.every(event => event.trusted));
      assert.equal(renderer.evaluate(pageId, "() => document.querySelector('[aria-label=\"New task\"]').value"), "",
        "guest apply modified the host textbox");
      assert.equal(renderer.evaluate(pageId, "() => typeof globalThis.__guestTrusted"), "undefined",
        "guest interaction was applied to the host page");
      evidence.observations.webview.interaction = actual;
      await main.query(`(() => { ${w}.webContents.focus();return true; })()`);
      renderer.command("select_page", [String(pageId), "--bringToFront=true"]);
      renderer.command("click", [String(pageId), renderer.uid(pageId, "textbox", "New task")]);
      evidence.regression = await verifyRegression();
    } else if (name === "window-visibility") {
      // Diagnostic output may be in the workspace; MCP screenshots must stay in its allowed temp root.
      screenshotDirectory = await mkdtemp(path.join(tmpdir(), "electron-advanced-shots-"));
      evidence.observations.screenshots = {};
      for (const state of ["hidden", "minimized"]) {
        await main.query(`(() => { ${w}.${state === "hidden" ? "hide" : "minimize"}(); return true; })()`);
        const before = await waitUntil(() => main.query(windowsQuery), items =>
          state === "hidden" ? !items[0].visible : items[0].minimized, `actual ${state} window`, 5000);
        let result;
        try { result = { captured: await screenshot(renderer, pageId, screenshotDirectory, state) }; }
        catch (error) { result = { rejected: error.message }; }
        const after = await main.query(windowsQuery);
        await main.query(`(() => { ${w}.restore(); ${w}.show(); ${w}.focus(); return true; })()`);
        await waitUntil(() => main.query(windowsQuery),
          items => items[0].visible && !items[0].minimized, "owned window restored", 5000);
        result.restored = await screenshot(renderer, pageId, screenshotDirectory, `${state}-restored`);
        evidence.observations.screenshots[state] = { before, result, after };
      }
      evidence.regression = await verifyRegression();
    } else {
      renderer.evaluate(pageId, `() => {
        const button=document.createElement("button");button.textContent="Open fixture dialog";
        button.onclick=event=>{globalThis.__dialogTrusted=event.isTrusted;console.clear();
          alert(${JSON.stringify(title)});globalThis.__dialogReturned=true;};
        document.body.prepend(button);return true;
      }`);
      renderer.click(pageId, "Open fixture dialog");
      const open = renderer.calls.at(-1).text;
      assert.ok(open.includes(title) && /dialog/iu.test(open), "no current dialog observation");
      // Discarding the test driver's output is not closing the actual dialog.
      evidence.dialogBeforeCalls = structuredClone(renderer.calls);
      renderer.calls.length = 0;
      const current = renderer.command("list_console_messages", [String(pageId), "--pageSize", "5"]);
      assert.ok(current.includes(title) && /dialog/iu.test(current), "dialog state depended on old output");
      renderer.command("handle_dialog", [String(pageId), "accept"]);
      const actual = renderer.evaluate(pageId, "() => ({trusted:globalThis.__dialogTrusted,returned:globalThis.__dialogReturned})");
      assert.deepEqual(actual, { trusted: true, returned: true });
      const closed = renderer.snapshot(pageId);
      assert.equal(closed.includes(title), false, "closed dialog still reported active");
      evidence.observations.dialog = { current, actual, closed };
      evidence.regression = await verifyRegression();
    }
    evidence.status = "passed";
    return evidence;
  } catch (error) {
    failure = error;
    evidence.status = "failed";
    evidence.error = error.message;
    console.error(JSON.stringify({ kind: "advanced-failure", name, stage: evidence.stage,
      mainPid: evidence.mainPid, initialWindow: evidence.observations.initialWindow,
      rendererSessionId: evidence.rendererSessionId, lastProviderCall: renderer?.calls.at(-1),
      appOutputTail: app?.output().slice(-1500) }));
    throw error;
  } finally {
    const cleanupErrors = [];
    evidence.mainQueries = main?.queries ?? [];
    evidence.utilityQueries = utility?.queries ?? [];
    evidence.rendererCalls = renderer?.calls ?? [];
    evidence.appOutput = app?.output() ?? "";
    try { await writeFile(path.join(directory, "evidence.json"), JSON.stringify(evidence, null, 2)); }
    catch (error) { cleanupErrors.push(error); }
    const cleanup = await Promise.allSettled([main?.close(), utility?.close(),
      Promise.resolve().then(() => renderer?.stop())]);
    cleanupErrors.push(...cleanup.filter(item => item.status === "rejected").map(item => item.reason));
    if (app) {
      const appCleanup = await Promise.allSettled([Promise.resolve().then(() => app.stop())]);
      cleanupErrors.push(...appCleanup.filter(item => item.status === "rejected").map(item => item.reason));
    }
    if (project) {
      const projectCleanup = await Promise.allSettled([removeProject(project)]);
      cleanupErrors.push(...projectCleanup.filter(item => item.status === "rejected").map(item => item.reason));
    }
    if (screenshotDirectory) {
      try {
        const actual = await realpath(screenshotDirectory);
        assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
        assert.ok(path.basename(actual).startsWith("electron-advanced-shots-"));
        await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch (error) { cleanupErrors.push(error); }
    }
    try {
      if (!artifactRoot) {
        const actual = await realpath(directory);
        assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
        assert.ok(path.basename(actual).startsWith("electron-advanced-"));
        if (!failure) await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        else console.error(`Advanced failure evidence retained: ${actual}`);
      }
    } catch (error) { cleanupErrors.push(error); }
    if (cleanupErrors.length && !failure) throw new AggregateError(cleanupErrors, "Advanced tool cleanup failed");
    if (cleanupErrors.length && failure) console.error(`Advanced cleanup errors: ${cleanupErrors.map(error => error.message).join("; ")}`);
  }
}
