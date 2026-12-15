import assert from "node:assert/strict";
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { appRoot, discovery, startApp, waitUntil } from "../support.mjs";
import { NodeCliFixture, RendererFixture } from "../tool-fixture.mjs";

const electron = 'process.mainModule.require("electron")';
export const recoveryNames = ["hmr", "main-restart", "lifecycle", "crash-and-exit"];

export function changedInspectorEndpoint(targets, oldEndpoint) {
  if (!Array.isArray(targets) || targets.length !== 1) return undefined;
  const endpoint = targets[0].webSocketDebuggerUrl;
  return typeof endpoint === "string" && endpoint.startsWith("ws://") && endpoint !== oldEndpoint ? endpoint : undefined;
}

export async function copyProject() {
  const directory = await mkdtemp(path.join(tmpdir(), "vue-project-"));
  for (const name of ["src", "package.json", "package-lock.json", "electron.vite.config.ts"]) {
    await cp(path.join(appRoot, name), path.join(directory, name), { recursive: true });
  }
  await symlink(path.join(appRoot, "node_modules"), path.join(directory, "node_modules"),
    process.platform === "win32" ? "junction" : "dir");
  return directory;
}

export async function removeProject(directory) {
  const actual = await realpath(directory);
  assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
  assert.ok(path.basename(actual).startsWith("vue-project-"));
  const link = path.join(directory, "node_modules");
  assert.equal((await lstat(link)).isSymbolicLink(), true);
  await unlink(link); // Never recurse into the shared dependency directory.
  await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

export async function runRecoveryScenario(name) {
  assert.ok(recoveryNames.includes(name));
  const marker = randomUUID();
  let project, app, node, renderer, restartObservation;
  let failure;
  try {
    project = ["hmr", "main-restart"].includes(name) ? await copyProject() : undefined;
    app = await startApp(project ? { project } : {});
    node = await new NodeCliFixture(app.mainUrl).ready();
    const pid = await node.query("process.pid");
    assert.equal(await node.query("process.ppid"), app.child.pid);
    const windows = await node.query(`${electron}.BrowserWindow.getAllWindows().map(w=>({id:w.id,title:w.getTitle()}))`);
    assert.equal(windows.length, 1);
    const windowId = windows[0].id;
    renderer = new RendererFixture();
    renderer.start(app.rendererUrl);
    let pageId = renderer.page();
    await waitUntil(() => renderer.evaluate(pageId, "() => document.querySelectorAll('li.task').length"),
      count => count === 2, "loaded task board", 10_000);
    if (name === "hmr") {
      renderer.evaluate(pageId, `() => { globalThis.__hmrMarker = ${JSON.stringify(marker)}; return true; }`);
      const file = path.join(project, "src/renderer/src/views/TaskBoard.vue");
      const text = await readFile(file, "utf8");
      assert.ok(text.includes("<h1>Tasks</h1>"));
      await writeFile(file, text.replace("<h1>Tasks</h1>", `<h1>Tasks ${marker}</h1>`));
      await waitUntil(() => renderer.evaluate(pageId, "() => document.querySelector('h1').textContent"),
        heading => heading.includes(marker), "real Vite HMR", 20_000);
      assert.equal(renderer.evaluate(pageId, "() => globalThis.__hmrMarker"), marker, "HMR unexpectedly reloaded the page");
      assert.equal(await node.query("process.pid"), pid, "renderer HMR restarted main");
    } else if (name === "main-restart") {
      const before = await discovery(app.mainPort);
      assert.ok(Array.isArray(before) && before.length === 1 && typeof before[0].webSocketDebuggerUrl === "string",
        "initial Inspector endpoint metadata is missing or ambiguous");
      const oldEndpoint = before[0].webSocketDebuggerUrl;
      await node.close(); node = undefined;
      const file = path.join(project, "src/main/index.ts");
      const text = await readFile(file, "utf8");
      await writeFile(file, `${text}\n(globalThis as Record<string, unknown>).__runtimeRevision = ${JSON.stringify(marker)};\n`);
      node = await waitUntil(async () => {
        let candidate;
        try {
          const endpoint = changedInspectorEndpoint(await discovery(app.mainPort), oldEndpoint);
          restartObservation = { endpointChanged: Boolean(endpoint) };
          if (!endpoint) return undefined; // Do not repeatedly attach to the runtime being replaced.
          candidate = await new NodeCliFixture(app.mainUrl).ready();
          const actualPid = await candidate.query("process.pid");
          const revisionMatches = await candidate.query("globalThis.__runtimeRevision ?? null") === marker;
          restartObservation = { endpointChanged: true, actualPid, revisionMatches };
          if (actualPid !== pid && revisionMatches) return candidate;
        } catch (error) { restartObservation = { ...restartObservation, error: error.message }; }
        if (candidate) await candidate.close();
        return undefined;
      }, Boolean, "fresh main process", 30_000);
      assert.equal(await node.query("process.ppid"), app.child.pid);
      pageId = await waitUntil(() => {
        try { return renderer.page(); } catch { return undefined; }
      }, Boolean, "renderer after main restart", 20_000);
      await waitUntil(() => renderer.evaluate(pageId, "() => document.querySelectorAll('li.task').length"),
        count => count === 2, "fresh renderer", 10_000);
      const title = `after-restart-${marker.slice(0, 8)}`;
      renderer.fill(pageId, "textbox", "New task", title);
      renderer.click(pageId, "Add");
      await waitUntil(() => renderer.evaluate(pageId, "() => document.body.innerText"), text => text.includes(title),
        "real input after restart", 10_000);
    } else if (name === "lifecycle") {
      renderer.evaluate(pageId, `() => { globalThis.__reloadMarker = ${JSON.stringify(marker)}; return true; }`);
      renderer.command("navigate_page", [String(pageId), "--type", "reload"]);
      pageId = renderer.page();
      await waitUntil(() => renderer.evaluate(pageId, "() => document.querySelectorAll('li.task').length"),
        count => count === 2, "page reload", 10_000);
      assert.equal(renderer.evaluate(pageId, "() => typeof globalThis.__reloadMarker"), "undefined");
      const newWindowId = await node.query(`(() => {
        const e=${electron}; const old=e.BrowserWindow.fromId(${windowId}); const p=old.webContents.getLastWebPreferences();
        const pth=process.getBuiltinModule("path"),fs=process.getBuiltinModule("fs"),cwd=process.cwd();
        const entry=JSON.parse(fs.readFileSync(pth.join(cwd,"package.json"),"utf8")).main;
        const preload=pth.resolve(pth.dirname(pth.resolve(cwd,entry)),"../preload/index.js");
        if (!process.getBuiltinModule("fs").existsSync(preload)) throw new Error("Fixture preload missing");
        const w=new e.BrowserWindow({show:true,webPreferences:{...p,preload}});
        w.loadURL(old.webContents.getURL()); old.destroy(); return w.id;
      })()`);
      assert.notEqual(newWindowId, windowId);
      pageId = await waitUntil(() => { try { return renderer.page(); } catch { return undefined; } },
        Boolean, "replacement window", 15_000);
      await waitUntil(() => renderer.evaluate(pageId, "() => document.querySelectorAll('li.task').length"),
        count => count === 2, "replacement page data", 10_000);
      renderer.snapshot(pageId);
    } else {
      await node.query(`(() => { ${electron}.BrowserWindow.fromId(${windowId}).webContents.forcefullyCrashRenderer(); return true; })()`);
      await waitUntil(() => node.query(`${electron}.BrowserWindow.fromId(${windowId}).webContents.isCrashed()`),
        Boolean, "renderer actually crashed", 10_000);
      let rejected = false;
      try { renderer.evaluate(pageId, "() => document.title"); } catch { rejected = true; }
      assert.equal(rejected, true, "crashed renderer incorrectly evaluated");
      await node.query(`(() => { ${electron}.BrowserWindow.fromId(${windowId}).webContents.reload(); return true; })()`);
      pageId = await waitUntil(() => { try { return renderer.page(); } catch { return undefined; } },
        Boolean, "crashed page rediscovery", 15_000);
      await waitUntil(() => renderer.evaluate(pageId, "() => document.querySelectorAll('li.task').length"),
        count => count === 2, "renderer recovery", 10_000);
      await node.query(`(() => { setTimeout(() => ${electron}.app.exit(3), 100); return "exit scheduled"; })()`);
      await node.close(); node = undefined;
      const exited = await Promise.race([app.exited, new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new Error("application exit deadline")), 10_000);
        timer.unref();
      })]);
      assert.equal(exited.code, 3, "development launcher did not expose the application exit code");
    }
    return { name, status: "passed" };
  } catch (error) {
    failure = error;
    const details = { restartObservation, appOutputTail: app?.output().slice(-2000) ?? "" };
    if (renderer) {
      try {
        const page = renderer.page();
        details.page = renderer.evaluate(page, "() => ({url:location.href,api:typeof window.api,body:document.body.innerText.slice(0,500)})");
        details.console = renderer.command("list_console_messages", [String(page), "--pageSize", "10"]);
      } catch { details.page = "unavailable"; }
    }
    if (node) {
      try { details.windows = await node.query(`${electron}.BrowserWindow.getAllWindows().map(w=>({id:w.id,url:w.webContents.getURL(),preload:w.webContents.getLastWebPreferences().preload}))`); }
      catch { details.windows = "unavailable"; }
    }
    error.message += `\nFixture diagnostics: ${JSON.stringify(details).slice(0,3000)}`;
    throw error;
  } finally {
    const cleanupErrors = [];
    const cleanup = await Promise.allSettled([node?.close(), Promise.resolve().then(() => renderer?.stop())]);
    cleanupErrors.push(...cleanup.filter(item => item.status === "rejected").map(item => item.reason));
    if (app) {
      const appCleanup = await Promise.allSettled([Promise.resolve().then(() => app.stop())]);
      cleanupErrors.push(...appCleanup.filter(item => item.status === "rejected").map(item => item.reason));
    }
    if (project) {
      const projectCleanup = await Promise.allSettled([removeProject(project)]);
      cleanupErrors.push(...projectCleanup.filter(item => item.status === "rejected").map(item => item.reason));
    }
    if (failure) {
      if (cleanupErrors.length) console.error(`Recovery cleanup errors (${name}): ${cleanupErrors.map(error => error.message).join("; ")}`);
    } else if (cleanupErrors.length) {
      throw new AggregateError(cleanupErrors, `Recovery fixture tool cleanup failed: ${cleanupErrors.map(error => error.message).join("; ")}`);
    }
  }
}
