import { createHash } from "node:crypto";
import { lstat, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skill = path.join(root, "skill/electron-runtime-debug");
const check = process.argv.length === 3 && process.argv[2] === "--check";
if (process.argv.length !== 2 && !check) throw new Error("usage: build-skill.mjs [--check]");

// Reject linked containers as well as linked files before reading or writing the package.
for (const directory of [path.dirname(skill), skill]) {
  const info = await lstat(directory);
  if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("Linked or invalid Skill directory");
}
const packageFiles = await filesIn(skill);

const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const lock = JSON.parse(await readFile(path.join(root, "package-lock.json"), "utf8"));
const entry = await readFile(path.join(skill, "SKILL.md"), "utf8");
const name = entry.match(/^name:\s*([a-z0-9-]+)\s*$/mu)?.[1];
const version = (await readFile(path.join(skill, "VERSION.md"), "utf8")).match(/^## (\d+\.\d+\.\d+)\b/mu)?.[1];
if (name !== "electron-runtime-debug" || !version) throw new Error("Invalid Skill name/version");
if (pkg.version !== version || lock.version !== version || lock.packages[""].version !== version) {
  throw new Error("package.json, package-lock.json and VERSION.md must identify the same release");
}
if (Object.keys(pkg.dependencies ?? {}).length || Object.keys(pkg.devDependencies ?? {}).length) {
  throw new Error("The instruction-only repository must not bundle server/adapter dependencies");
}

const license = await readFile(path.join(root, "LICENSE"));
if (check) {
  if (!license.equals(await readFile(path.join(skill, "LICENSE")))) throw new Error("Stale packaged LICENSE");
}
if (!packageFiles.includes("LICENSE")) packageFiles.push("LICENSE");

async function filesIn(directory, prefix = "") {
  const files = [];
  for (const item of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
    const relative = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isSymbolicLink()) throw new Error(`Linked package entry: ${relative}`);
    if (relative === "manifest.json" && !item.isFile()) throw new Error("Invalid manifest target");
    if (item.isDirectory()) files.push(...await filesIn(path.join(directory, item.name), relative));
    else if (item.isFile()) {
      if (relative === "manifest.json") continue;
      if (!relative.endsWith(".md") && relative !== "LICENSE") {
        throw new Error(`Unexpected executable/data in instruction package: ${relative}`);
      }
      files.push(relative);
    } else throw new Error(`Unsupported package entry: ${relative}`);
  }
  return files;
}

const hashes = {};
for (const filename of packageFiles.sort()) {
  // Hash the bytes to be written; a first build may not have a packaged LICENSE yet.
  const contents = filename === "LICENSE" ? license : await readFile(path.join(skill, filename));
  if (filename.endsWith(".md")) {
    const text = contents.toString("utf8");
    const links = [
      ...[...text.matchAll(/\[[^\]]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)/gu)].map(match => match[1] ?? match[2]),
      ...[...text.matchAll(/^\s*\[[^\]]+\]:\s*(?:<([^>\n]+)>|(\S+))/gmu)].map(match => match[1] ?? match[2]),
    ];
    for (const href of links) {
      if (/^(?:https?:|mailto:|#)/iu.test(href)) continue;
      let decoded;
      try { decoded = decodeURIComponent(href.split("#")[0]); }
      catch { throw new Error(`Invalid percent-encoding in packaged reference: ${filename} -> ${href}`); }
      const target = path.resolve(skill, path.dirname(filename), decoded);
      const relative = path.relative(skill, target);
      if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error(`Reference escapes instruction package: ${filename} -> ${href}`);
      }
      if (!(await lstat(target)).isFile()) throw new Error(`Missing packaged reference: ${filename} -> ${href}`);
    }
  }
  hashes[filename] = createHash("sha256").update(contents).digest("hex");
}
const manifest = {
  schemaVersion: 2,
  kind: "instruction-only",
  name,
  skillVersion: version,
  files: hashes,
};
const bytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
const target = path.join(skill, "manifest.json");
if (check) {
  if (!bytes.equals(await readFile(target))) throw new Error("Stale instruction manifest; run npm run build:skill");
} else {
  // All package paths and references have been checked before either output is changed.
  await writeFile(path.join(skill, "LICENSE"), license);
  await writeFile(target, bytes);
}
console.log(JSON.stringify({ kind: manifest.kind, skillVersion: version, packagedFiles: Object.keys(hashes).length }));
