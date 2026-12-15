import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { startApp, freePort, waitUntil } from "../support.mjs";
import { NodeCliFixture, RendererFixture, activateUtility } from "../tool-fixture.mjs";
import { verifyScenario } from "../verification.mjs";

export const scenarioOptions = {
  healthy: {},
  "ipc-channel": { fault: "ipc-channel" },
  "missing-field": { fault: "missing-field" },
  "stale-add": { fault: "stale-add" },
  "damaged-data": { store: "{invalid json" },
  "main-window": { files: { "window.json": "{invalid json" }, windowless: true },
  preload: { fault: "preload-path" },
  "silent-send": { fault: "silent-send" },
  utility: {},
  windows: { noise: 800, env: { APP_DEVTOOLS: "true", APP_OPEN_SETTINGS: "true" } },
};

const electron = 'process.mainModule.require("electron")';
const windowQuery = `${electron}.BrowserWindow.getAllWindows().map(w=>({id:w.id,title:w.getTitle(),url:w.webContents.getURL()}))`;
const readUi = `() => {
  const text = document.body.innerText;
  const counter = text.match(/(\\d+) open of (\\d+)/);
  return {
    bridgeAvailable: typeof window.api === "object",
    heading: document.querySelector("h1")?.innerText ?? "",
    total: counter ? Number(counter[2]) : 0,
    rows: document.querySelectorAll("li.task").length,
    visibleTitles: [...document.querySelectorAll("li.task label span")].map(el => el.textContent),
    query: document.querySelector('input[type="search"]')?.value ?? "",
    error: document.querySelector('[role="alert"]')?.textContent ?? "",
    lastSync: text.match(/Last sync: ([^\\n]+)/)?.[1]?.trim() ?? "",
    events: globalThis.__fixtureEvents ?? []
  };
}`;

async function cleanupArtifactDirectory(directory) {
  const actual = await realpath(directory);
  if (path.dirname(actual).toLowerCase() !== (await realpath(tmpdir())).toLowerCase() ||
    !path.basename(actual).startsWith("electron-regression-")) throw new Error("Unsafe regression artifact cleanup");
  await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

export async function runRuntimeScenario(name, { project, artifactRoot, keepArtifacts = false } = {}) {
  if (!Object.hasOwn(scenarioOptions, name)) throw new Error(`Unknown new-runtime scenario: ${name}`);
  const runId = randomUUID();
  const title = `runtime-${runId.slice(0, 8)}-中文`;
  const outputDir = artifactRoot ?? await mkdtemp(path.join(tmpdir(), "electron-regression-"));
  await mkdir(outputDir, { recursive: true });
  const options = { ...scenarioOptions[name], ...(project ? { project } : {}) };
  if (name === "utility") options.indexerPort = await freePort();
  let app, main, utility, renderer;
  let succeeded = false;
  let failure;
  const evidence = { runId, title, calls: [] };
  try {
    app = await startApp(options);
    evidence.expected = { runId, launchPid: app.child.pid, title };
    main = await new NodeCliFixture(app.mainUrl).ready();
    const pid = await main.query("process.pid");
    const parentPid = await main.query("process.ppid");
    const windows = await main.query(windowQuery);
    evidence.main = { pid, parentPid, windows, queries: main.queries };
    if (name === "main-window") {
      evidence.mainOutput = app.output();
      evidence.paused = main.paused;
      verifyScenario(name, evidence);
      succeeded = true;
      return evidence;
    }
    renderer = new RendererFixture();
    renderer.start(app.rendererUrl);
    const pageId = renderer.page();
    evidence.page = { id: pageId, ...renderer.evaluate(pageId, "() => ({title:document.title,url:location.href})") };
    if (name !== "preload") {
      await waitUntil(() => renderer.evaluate(pageId, readUi), ui => ui.heading === "Tasks", "Task Board ready", 15_000);
    }
    // Navigation/title propagation to BrowserWindow can lag behind the renderer.
    // Keep the cross-process identity assertion; observe a current main snapshot instead of the startup one.
    evidence.main.windows = await waitUntil(() => main.query(windowQuery),
      current => current.some(w => w.title === evidence.page.title && w.url === evidence.page.url),
      `main window matching renderer ${JSON.stringify(evidence.page)}`, 10_000);
    if (JSON.stringify(windows) !== JSON.stringify(evidence.main.windows)) {
      console.log(JSON.stringify({ scenario: name, kind: "main-window-metadata-refreshed",
        previous: windows, current: evidence.main.windows }));
    }
    if (name === "windows") {
      // Reload once so this run produces fresh console noise after the provider attached.
      renderer.command("navigate_page", [String(pageId), "--type", "reload"]);
      await waitUntil(() => renderer.evaluate(pageId, readUi), ui => ui.heading === "Tasks", "Task Board reloaded", 15_000);
    }
    renderer.evaluate(pageId, `() => {
      globalThis.__fixtureEvents = [];
      for (const type of ["input","click"]) document.addEventListener(type, e =>
        globalThis.__fixtureEvents.push({type,trusted:e.isTrusted}), {capture:true});
      return true;
    }`);
    if (name === "damaged-data") {
      // A browser tool attached after startup need not replay the old console.
      // Reproduce the same unchanged fixture failure via the project's page reload.
      renderer.command("navigate_page", [String(pageId), "--type", "reload"]);
      await waitUntil(() => renderer.evaluate(pageId, readUi), ui => ui.error.includes("Could not load tasks"),
        "fresh data-load failure", 10_000);
    }
    if (name === "preload") {
      // The current runtime's getLastWebPreferences omits the constructor's preload path.
      // Derive this fixture's configured path from its actual module location and active fixture config.
      const config = await main.query(`(() => {
        const p=process.getBuiltinModule("path"),f=process.getBuiltinModule("fs"),cwd=process.cwd();
        const entry=JSON.parse(f.readFileSync(p.join(cwd,"package.json"),"utf8")).main;
        return {directory:p.dirname(p.resolve(cwd,entry)),fault:process.env.APP_FAULT};
      })()`);
      if (config.fault !== "preload-path") throw new Error("Wrong active fixture preload configuration");
      evidence.main.preloadPath = path.resolve(config.directory, "../preload/index.mjs");
      evidence.main.preloadExists = await main.query(`process.getBuiltinModule("fs").existsSync(${JSON.stringify(evidence.main.preloadPath)})`);
    }
    if (name === "ipc-channel") {
      // Fixture/runtime-specific introspection, not a promised public Electron API.
      // The Skill may instead use actual project source/configuration when this is unavailable.
      evidence.main.invokeHandlers = await main.query(`(() => { const m=${electron}.ipcMain._invokeHandlers; return {
        available:typeof m?.has==="function",add:m?.has("tasks:add"),create:m?.has("tasks:create")}; })()`);
    }
    if (name === "utility") {
      const processes = await main.query(`${electron}.app.getAppMetrics().filter(p=>p.name==="task-indexer").map(p=>({pid:p.pid,name:p.name}))`);
      if (processes.length !== 1) throw new Error("Ambiguous business utility");
      evidence.expected.utilityPid = processes[0].pid;
      await activateUtility(processes[0].pid, app.indexerPort);
      utility = await new NodeCliFixture(`http://127.0.0.1:${app.indexerPort}`).ready();
    }
    if (name === "stale-add") {
      renderer.fill(pageId, "textbox", "New task", "past-failure");
      renderer.click(pageId, "Add");
      await waitUntil(() => renderer.command("list_console_messages", [String(pageId), "--pageSize", "50"]),
        text => text.includes("disk full"), "historical failure", 10_000);
    }
    renderer.command("list_console_messages", [String(pageId), "--pageSize", "50"]);
    evidence.consoleBeforeIndex = renderer.calls.length - 1;
    const mainOutputBoundary = app.output().length;
    if (["healthy", "utility", "stale-add", "ipc-channel", "missing-field"].includes(name)) {
      renderer.fill(pageId, "textbox", "New task", title);
      renderer.click(pageId, "Add");
      if (["healthy", "utility", "stale-add"].includes(name)) {
        await waitUntil(() => renderer.evaluate(pageId, readUi), ui => ui.total === 3, "actual add", 10_000);
        renderer.fill(pageId, "searchbox", "Search tasks", title);
        await waitUntil(() => renderer.evaluate(pageId, readUi),
          ui => ui.visibleTitles.length === 1 && ui.visibleTitles[0] === title, "utility-backed search", 10_000);
      } else {
        await waitUntil(() => renderer.command("list_console_messages", [String(pageId), "--pageSize", "50"]),
          text => text.includes(name === "ipc-channel" ? "tasks:add" : "name"), "new renderer failure", 10_000);
      }
    }
    if (name === "silent-send") {
      renderer.click(pageId, "Sync");
      evidence.main.listeners = await main.query(`${electron}.ipcMain.listenerCount("sync:start")`);
      evidence.main.alternativeListeners = await main.query(`${electron}.ipcMain.listenerCount("sync-start")`);
    }
    if (utility) {
      evidence.utility = { pid: await utility.query("process.pid"), size: await utility.query("indexer.size()"), queries: utility.queries };
    }
    evidence.ui = renderer.evaluate(pageId, readUi);
    evidence.uiCallIndex = renderer.calls.length - 1;
    evidence.calls = renderer.calls;
    evidence.rendererOutput = renderer.command("list_console_messages", [String(pageId), "--pageSize", "50"]);
    evidence.consoleAfterIndex = renderer.calls.length - 1;
    if (name === "windows") {
      evidence.main.devtools = await main.query(`${electron}.BrowserWindow.getAllWindows().map(w=>({
        title: w.getTitle(), url: w.webContents.getURL(), devToolsOpened: w.webContents.isDevToolsOpened()
      }))`);
      evidence.rendererPages = renderer.command("list_pages");
    }
    evidence.mainOutput = app.output();
    evidence.mainOutputAfter = evidence.mainOutput.slice(mainOutputBoundary);
    try { evidence.tasks = JSON.parse(await readFile(path.join(app.dataDir, "tasks.json"), "utf8")); }
    catch { evidence.tasks = []; }
    if (name === "healthy") {
      const screenshot = path.join(outputDir, "page.png");
      renderer.command("take_screenshot", [String(pageId), "--filePath", screenshot]);
      const png = await readFile(screenshot);
      if (!png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error("Invalid screenshot");
    }
    evidence.paused = main.paused;
    await writeFile(path.join(outputDir, "evidence.json"), JSON.stringify(evidence, null, 2));
    try { verifyScenario(name, evidence); }
    catch (error) {
      error.message += `\nIdentity observations: ${JSON.stringify({ mainPid: evidence.main.pid,
        windows: evidence.main.windows, page: evidence.page })}`;
      throw error;
    }
    if (name === "healthy") {
      await main.pause();
      try {
        assert.throws(() => verifyScenario(name, { ...evidence, paused: main.paused }), /paused inspection/u);
      } finally {
        await main.resume();
      }
    }
    succeeded = true;
    return evidence;
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    const cleanupErrors = [];
    const toolCleanup = await Promise.allSettled([
      main?.close(), utility?.close(), Promise.resolve().then(() => renderer?.stop()),
    ]);
    cleanupErrors.push(...toolCleanup.filter(item => item.status === "rejected").map(item => item.reason));
    if (app) {
      const appCleanup = await Promise.allSettled([Promise.resolve().then(() => app.stop())]);
      cleanupErrors.push(...appCleanup.filter(item => item.status === "rejected").map(item => item.reason));
    }
    if (!artifactRoot && succeeded && !keepArtifacts) {
      try { await cleanupArtifactDirectory(outputDir); }
      catch (error) { cleanupErrors.push(error); }
    }
    if (!succeeded) console.error(`Runtime scenario failed (${name}); local artifact directory: ${outputDir}`);
    if (failure) {
      if (cleanupErrors.length) console.error(`Runtime cleanup errors (${name}): ${cleanupErrors.map(error => error.message).join("; ")}`);
    } else if (cleanupErrors.length) {
      throw new AggregateError(cleanupErrors, `Official tool cleanup failed: ${cleanupErrors.map(error => error.message).join("; ")}`);
    }
  }
}
