import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
async function markdown(directory) {
  const result = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const name = path.join(directory, item.name);
    if (item.isDirectory()) result.push(...await markdown(name));
    else if (item.name.endsWith(".md")) result.push(name);
  }
  return result;
}

test("current README, docs and installed Skill references point to real files", async () => {
  const files = [
    ...await markdown(path.join(root, "docs")),
    ...await markdown(path.join(root, "skill/electron-runtime-debug")),
    ...["README.md", "README.zh-CN.md", "CONTRIBUTING.md"].map(name => path.join(root, name)),
  ];
  const broken = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    for (const match of text.matchAll(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/gu)) {
      const target = path.resolve(path.dirname(file), decodeURIComponent(match[1].split("#")[0]));
      try { await stat(target); }
      catch { broken.push(`${path.relative(root, file)} -> ${match[1]}`); }
    }
  }
  assert.deepEqual(broken, []);
});

test("platform text exports UTF-8 and accepts only an exact description roundtrip", async () => {
  const invoke = (args, input) => spawnSync(process.execPath, ["scripts/platform-text.mjs", ...args],
    { cwd: root, input, encoding: "utf8", timeout: 10_000 });
  const brief = invoke(["brief"]);
  const detail = invoke(["detail"]);
  assert.equal(brief.status, 0, brief.stderr);
  assert.equal(detail.status, 0, detail.stderr);
  assert.ok(brief.stdout.includes("Electron"));
  assert.ok(detail.stdout.includes("纯说明 Skill"));
  const exact = invoke(["--verify"], JSON.stringify({ record: { briefDesc: brief.stdout, detailDoc: detail.stdout } }));
  assert.equal(exact.status, 0, exact.stdout);
  const wrong = invoke(["--verify"], JSON.stringify({ briefDesc: "old server description", detailDoc: detail.stdout }));
  assert.notEqual(wrong.status, 0);
  assert.equal(JSON.parse(wrong.stdout).ok, false);
});

test("runtime CI prepares the locked Electron binary before starting the app", async () => {
  const workflow = await readFile(path.join(root, ".github/workflows/ci.yml"), "utf8");
  const fixture = workflow.indexOf("npm ci --prefix examples/vue-vite-app");
  const installer = workflow.indexOf("node examples/vue-vite-app/node_modules/electron/install.js");
  const regression = workflow.indexOf("npm run test:e2e");
  assert.ok(fixture >= 0 && installer > fixture && regression > installer,
    "npm ci alone does not prepare the locked Electron package's path.txt/binary");
});
