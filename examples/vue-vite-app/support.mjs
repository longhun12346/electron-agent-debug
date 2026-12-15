// Fixture lifecycle only. No MCP, Node Inspector or CDP debugging client.
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

export const appRoot = path.dirname(fileURLToPath(import.meta.url));
export const electronVite = path.join(appRoot, "node_modules/electron-vite/bin/electron-vite.js");

export function fixtureEnvironment(extra = {}) {
  const allowed = new Set(["PATH", "HOME", "SYSTEMROOT", "SYSTEMDRIVE", "TEMP", "TMP", "USERPROFILE", "APPDATA",
    "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH", "DISPLAY", "XAUTHORITY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR"]);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toUpperCase())));
  return { ...env, ...extra };
}

export async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise(resolve => server.close(resolve));
  if (!address || typeof address === "string") throw new Error("port allocation failed");
  return String(address.port);
}

export async function waitUntil(read, accept, label, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (accept(last)) return last;
    await delay(50);
  }
  throw new Error(`${label} deadline; last observation: ${String(JSON.stringify(last) ?? "undefined").slice(0, 1000)}`);
}

// Only fixture readiness metadata, not a CDP/Inspector request/response client.
export async function discovery(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) });
    return response.ok ? await response.json() : undefined;
  } catch { return undefined; }
}

export async function stopChild(child, graceful) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  graceful ? graceful() : child.kill();
  try {
    await deadline(exited, 3000, "graceful exit deadline");
  } catch { child.kill("SIGKILL"); }
  await deadline(exited, 3000, "child did not exit after termination");
}

function deadline(promise, milliseconds, label) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label)), milliseconds);
  })]).finally(() => clearTimeout(timer));
}

export async function stopTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  if (process.platform === "win32") {
    const result = spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"],
      { stdio: "ignore", timeout: 8000, windowsHide: true });
    if (result.error) throw result.error;
  } else {
    try { process.kill(-child.pid, "SIGKILL"); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  await deadline(exited, 8000, "fixture process-tree exit deadline");
}

export async function removeFixtureData(directory) {
  const actual = await realpath(directory);
  const parent = await realpath(tmpdir());
  if (path.dirname(actual).toLowerCase() !== parent.toLowerCase() || !path.basename(actual).startsWith("vue-app-")) {
    throw new Error("Refusing cleanup outside the created fixture data directory");
  }
  await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function startAppOnce({ fault = "", store, files = {}, windowless = false, noise = 0,
  indexerPort, mainPort: selectedMainPort, rendererPort: selectedRendererPort,
  env: extra = {}, project = appRoot } = {}) {
  // Reusing owned, released ports lets one native MCP host test app restarts.
  const [mainPort, rendererPort] = [selectedMainPort ?? await freePort(), selectedRendererPort ?? await freePort()];
  const dataDir = await mkdtemp(path.join(tmpdir(), "vue-app-"));
  if (store !== undefined) await writeFile(path.join(dataDir, "tasks.json"), store);
  for (const [name, content] of Object.entries(files)) {
    const target = path.resolve(dataDir, name);
    if (path.dirname(target) !== dataDir) throw new Error("Fixture file must be directly inside its data directory");
    await writeFile(target, content);
  }
  const args = [path.join(project, "node_modules/electron-vite/bin/electron-vite.js"),
    "dev", "--watch", "--inspect", mainPort, "--remoteDebuggingPort", rendererPort];
  if (process.env.TEST_ELECTRON_NO_SANDBOX === "true") args.push("--noSandbox");
  const env = fixtureEnvironment({ APP_DATA_DIR: dataDir, APP_FAULT: fault, APP_NOISE: String(noise), ...extra });
  if (indexerPort) env.APP_INDEXER_INSPECT_PORT = String(indexerPort);
  const child = spawn(process.execPath, args,
    { cwd: project, env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { output = (output + chunk).slice(-100_000); });
  const exited = new Promise(resolve => {
    child.once("error", error => resolve({ error: error.message }));
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  try {
    await waitUntil(() => discovery(mainPort), Array.isArray, "main readiness", 60_000);
    await waitUntil(() => discovery(rendererPort), targets => Array.isArray(targets) &&
      (windowless || targets.some(t => t.type === "page" && t.url.startsWith("http://localhost"))),
    "renderer readiness", 60_000);
  } catch (error) {
    const cleanup = await Promise.allSettled([stopTree(child), removeFixtureData(dataDir)]);
    const failures = cleanup.filter(r => r.status === "rejected").map(r => r.reason.message);
    throw new Error(`${error.message}\n${output.slice(-3000)}\n${failures.join("\n")}`);
  }
  return {
    child, exited, dataDir, mainPort, rendererPort, indexerPort, project,
    mainUrl: `http://127.0.0.1:${mainPort}`, rendererUrl: `http://127.0.0.1:${rendererPort}`,
    output: () => output,
    stop: async () => {
      const tree = await Promise.allSettled([stopTree(child)]);
      const data = await Promise.allSettled([removeFixtureData(dataDir)]);
      const errors = [...tree, ...data].filter(result => result.status === "rejected").map(result => result.reason);
      if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
    },
  };
}

export async function startApp(options = {}) {
  const pinned = options.mainPort !== undefined || options.rendererPort !== undefined;
  const attempts = pinned ? 1 : 2;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await startAppOnce(options);
    } catch (error) {
      lastError = error;
      const portConflict = /address already in use|EADDRINUSE/iu.test(error.message);
      if (pinned || !portConflict || attempt === attempts - 1) throw error;
    }
  }
  throw lastError;
}
