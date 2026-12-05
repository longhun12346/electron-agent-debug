// Attach-only external-project connectivity check. Caller owns and starts the real development app.
import { NodeCliFixture, RendererFixture } from "../vue-vite-app/tool-fixture.mjs";

const [mainUrl, browserUrl, title] = [
  process.env.ELECTRON_E2E_MAIN_URL, process.env.ELECTRON_E2E_CDP_URL, process.env.ELECTRON_E2E_PAGE_TITLE,
];
if (!mainUrl || !browserUrl || !title) {
  throw new Error("Provide actual ELECTRON_E2E_MAIN_URL, ELECTRON_E2E_CDP_URL and ELECTRON_E2E_PAGE_TITLE; this check does not start/build an app");
}
for (const value of [mainUrl, browserUrl]) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username || url.password) throw new Error("External test accepts explicit local development endpoints only");
}
let node, renderer;
try {
  node = await new NodeCliFixture(mainUrl).ready();
  const pid = await node.query("process.pid");
  const windows = await node.query('process.mainModule.require("electron").BrowserWindow.getAllWindows().map(w=>({title:w.getTitle(),url:w.webContents.getURL()}))');
  renderer = new RendererFixture();
  renderer.start(browserUrl);
  const pageId = renderer.page(title);
  const actual = renderer.evaluate(pageId, "() => ({title:document.title,url:location.href})");
  if (!windows.some(w => w.title === actual.title && w.url === actual.url)) throw new Error("Renderer and main window do not match");
  const snapshot = renderer.snapshot(pageId);
  if (!snapshot.includes("RootWebArea")) throw new Error("No actual page snapshot");
  console.log(JSON.stringify({
    status: "CONNECTIVITY_VERIFIED", mainPid: pid, pageId,
    scope: "External tool connectivity and object identity only; not business PASS or all-project compatibility",
  }));
} finally {
  const cleanup = await Promise.allSettled([node?.close(), Promise.resolve().then(() => renderer?.stop())]);
  const failed = cleanup.filter(result => result.status === "rejected");
  if (failed.length) throw new Error(`Tool cleanup failed: ${failed.map(result => result.reason.message).join("; ")}`);
}
