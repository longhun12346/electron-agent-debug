import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const excluded = new Set(["node_modules", "out", "out-esm", "build", "target", "release", "artifacts"]);
async function scripts(directory) {
  const found = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    if (item.isDirectory()) {
      if (!excluded.has(item.name)) found.push(...await scripts(path.join(directory, item.name)));
    } else if (/\.(?:mjs|cjs|js)$/u.test(item.name)) found.push(path.join(directory, item.name));
  }
  return found;
}
const files = (await Promise.all(["scripts", "tests", "examples"].map((dir) => scripts(path.join(root, dir))))).flat().sort();
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { cwd: root, stdio: "inherit", timeout: 15_000 });
  if (result.status !== 0 || result.error) throw new Error(`Syntax check failed: ${path.relative(root, file)}`);
}
console.log(JSON.stringify({ checkedJavaScriptFiles: files.length, scope: "JavaScript syntax only; not Electron/TypeScript execution" }));
