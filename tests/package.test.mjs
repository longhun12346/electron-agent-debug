import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "skill/electron-runtime-debug");
const python = ["python3", "python"].find(command => {
  const result = spawnSync(command, ["--version"], { encoding: "utf8", timeout: 10_000 });
  const match = `${result.stdout ?? ""}${result.stderr ?? ""}`.match(/Python 3\.(\d+)/u);
  return result.status === 0 && match && Number(match[1]) >= 9;
});

async function temporary(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "electron-skill-test-"));
  t.after(async () => {
    const actual = await realpath(directory);
    const parent = await realpath(tmpdir());
    assert.equal(path.dirname(actual).toLowerCase(), parent.toLowerCase());
    assert.ok(path.basename(actual).startsWith("electron-skill-test-"));
    await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return directory;
}

async function files(directory, prefix = "") {
  const result = [];
  for (const item of await readdir(path.join(directory, prefix), { withFileTypes: true })) {
    assert.equal(item.isSymbolicLink(), false, "instruction package must not contain links");
    const filename = path.join(prefix, item.name);
    if (item.isDirectory()) result.push(...await files(directory, filename));
    else result.push(filename.replaceAll("\\", "/"));
  }
  return result.sort();
}

async function clone(t) {
  const directory = await temporary(t);
  await mkdir(path.join(directory, "scripts"));
  await mkdir(path.join(directory, "skill"));
  await cp(source, path.join(directory, "skill/electron-runtime-debug"), { recursive: true });
  for (const name of ["package.json", "package-lock.json", "LICENSE"]) {
    await cp(path.join(root, name), path.join(directory, name));
  }
  for (const name of ["build-skill.mjs", "package-skill.py"]) {
    await cp(path.join(root, "scripts", name), path.join(directory, "scripts", name));
  }
  return directory;
}

function build(directory, check = false) {
  return spawnSync(process.execPath, ["scripts/build-skill.mjs", ...(check ? ["--check"] : [])],
    { cwd: directory, encoding: "utf8", timeout: 15_000 });
}

test("instruction manifest covers exact bytes and the package has no runtime", async () => {
  const manifest = JSON.parse(await readFile(path.join(source, "manifest.json"), "utf8"));
  assert.equal(manifest.kind, "instruction-only");
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.name, "electron-runtime-debug");
  const actual = await files(source);
  assert.deepEqual(actual, [...Object.keys(manifest.files), "manifest.json"].sort());
  for (const [name, digest] of Object.entries(manifest.files)) {
    assert.ok(name.endsWith(".md") || name === "LICENSE", `executable/data cannot ship: ${name}`);
    assert.equal(createHash("sha256").update(await readFile(path.join(source, name))).digest("hex"), digest);
  }
  assert.deepEqual(await readFile(path.join(source, "LICENSE")), await readFile(path.join(root, "LICENSE")));
});

test("the orchestration repository does not retain old server sources, clients or exclusive TS tests", async () => {
  for (const name of ["src", "tsconfig.json", "tsconfig.check.json", "scripts/skill-launcher.cjs",
    "tests/helpers/mcp-process.ts", "tests/helpers/fake-electron-app.cjs", "tests/helpers/isolated-runtime-guard.cjs"]) {
    await assert.rejects(lstat(path.join(root, name)), { code: "ENOENT" }, `old implementation still present: ${name}`);
  }
  for (const name of ["runtime", "dist"]) {
    const tracked = spawnSync("git", ["ls-files", "--", name], { cwd: root, encoding: "utf8" });
    if (tracked.error) {
      assert.fail(`git is required to verify that ${name}/ is not tracked (${tracked.error.code ?? "error"}: ${tracked.error.message}); install Git or run outside a stripped environment`);
    }
    assert.equal(tracked.status, 0, `git ls-files failed for ${name}/: ${tracked.stderr}`);
    assert.equal(tracked.stdout.trim(), "", `tracked old build files still present under ${name}`);
  }
  assert.deepEqual((await readdir(path.join(root, "tests"))).filter(name => name.endsWith(".test.ts")), []);
});

test("package, lock, Skill, plugin and marketplace use one release identity without bundled tools", async () => {
  const read = async name => JSON.parse(await readFile(path.join(root, name), "utf8"));
  const pkg = await read("package.json");
  const lock = await read("package-lock.json");
  const manifest = await read("skill/electron-runtime-debug/manifest.json");
  const plugin = await read(".claude-plugin/plugin.json");
  const market = await read(".claude-plugin/marketplace.json");
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
  assert.equal(Object.keys(lock.packages).length, 1);
  assert.equal(manifest.skillVersion, pkg.version);
  assert.equal(plugin.version, pkg.version);
  assert.equal(plugin.name, manifest.name);
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(plugin.mcpServers, undefined);
  const entry = market.plugins.find(value => value.name === plugin.name);
  assert.ok(entry);
  assert.equal(path.resolve(root, entry.source), root);
  assert.equal(entry.mcpServers, undefined);
  assert.equal(path.resolve(root, plugin.skills[0]), path.dirname(source));
  assert.deepEqual((await read("skills.sh.json")).paths, ["./skill"]);
});

test("reproducible ZIP installs exact portable bytes in a directory with spaces", async t => {
  assert.ok(python, "Python 3.9+ is required for real archive verification");
  const directory = await clone(t);
  const run = (...args) => spawnSync(python, args, { cwd: directory, encoding: "utf8", timeout: 30_000 });
  for (const archive of ["first.zip", "repeat.zip"]) {
    const result = run("scripts/package-skill.py", archive);
    assert.equal(result.status, 0, result.stderr);
  }
  assert.deepEqual(await readFile(path.join(directory, "first.zip")), await readFile(path.join(directory, "repeat.zip")));
  const installed = path.join(directory, "installation with spaces");
  const extracted = run("-c", "import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", "first.zip", installed);
  assert.equal(extracted.status, 0, extracted.stderr);
  for (const name of await files(source)) {
    assert.deepEqual(await readFile(path.join(installed, "electron-runtime-debug", name)), await readFile(path.join(source, name)));
  }
});

test("check and archive reject changed or missing packaged files", async t => {
  assert.ok(python, "Python 3.9+ is required");
  for (const mode of ["changed", "missing"]) {
    const directory = await clone(t);
    const target = path.join(directory, "skill/electron-runtime-debug/references/node-cli.md");
    if (mode === "changed") await writeFile(target, "# Modified without updating the manifest\n");
    else await rm(target);
    const checked = build(directory, true);
    assert.notEqual(checked.status, 0, `${mode} source unexpectedly passed manifest check`);
    const archived = spawnSync(python, ["scripts/package-skill.py", "bad.zip"],
      { cwd: directory, encoding: "utf8", timeout: 15_000 });
    assert.notEqual(archived.status, 0, `${mode} source unexpectedly produced a valid release`);
  }
});

test("build rejects executable additions and escaping references rather than signing them", async t => {
  for (const mode of ["executable", "escape"]) {
    const directory = await clone(t);
    const skill = path.join(directory, "skill/electron-runtime-debug");
    await writeFile(path.join(skill, "LICENSE"), "Original notice must not change on invalid input");
    const before = await Promise.all(["LICENSE", "manifest.json"].map(file => readFile(path.join(skill, file))));
    if (mode === "executable") await writeFile(path.join(skill, "server.cjs"), "process.stdout.write('unexpected');");
    else {
      await writeFile(path.join(directory, "outside.md"), "# Not part of the Skill");
      await writeFile(path.join(skill, "references/node-cli.md"), "[outside](../../outside.md)\n");
    }
    const result = build(directory);
    assert.notEqual(result.status, 0, `${mode} addition was accepted`);
    assert.match(result.stderr, mode === "executable" ? /Unexpected executable/u : /Reference escapes/u);
    assert.deepEqual(await Promise.all(["LICENSE", "manifest.json"].map(file => readFile(path.join(skill, file)))), before);
  }
});

for (const name of ["LICENSE", "manifest.json"]) {
  test(`build rejects linked ${name} before changing any output`, async t => {
    const directory = await clone(t);
    const skill = path.join(directory, "skill/electron-runtime-debug");
    const linked = path.join(skill, name);
    const outside = path.join(directory, "outside-output.txt");
    await writeFile(path.join(skill, "LICENSE"), "Original packaged notice");
    await writeFile(outside, "Outside file must remain unchanged");
    await unlink(linked);
    try {
      await symlink(outside, linked, "file");
    } catch (error) {
      if (!["EPERM", "EACCES", "ENOSYS"].includes(error.code)) throw error;
      t.skip(`File symlink creation unavailable (${error.code}); output preservation was not verified`);
      return;
    }
    try {
      const before = await Promise.all(["LICENSE", "manifest.json"].map(file => readFile(path.join(skill, file))));
      const result = build(directory);
      assert.notEqual(result.status, 0, "Linked output unexpectedly passed");
      assert.match(result.stderr, /Linked package entry/u);
      assert.deepEqual(await readFile(outside), Buffer.from("Outside file must remain unchanged"));
      assert.deepEqual(await Promise.all(["LICENSE", "manifest.json"].map(file => readFile(path.join(skill, file)))), before);
    } finally {
      await unlink(linked);
    }
  });
}

for (const container of ["skill", "skill/electron-runtime-debug"]) {
  test(`build rejects linked ${container} directory before changing outside files`, async t => {
    const directory = await clone(t);
    const linked = path.join(directory, container);
    const outside = path.join(directory, "outside-package");
    await rename(linked, outside);
    const actualPackage = container === "skill" ? path.join(outside, "electron-runtime-debug") : outside;
    await writeFile(path.join(actualPackage, "LICENSE"), "Outside notice must remain unchanged");
    try {
      await symlink(outside, linked, process.platform === "win32" ? "junction" : "dir");
    } catch (error) {
      if (!["EPERM", "EACCES", "ENOSYS"].includes(error.code)) throw error;
      t.skip(`Directory link creation unavailable (${error.code}); output preservation was not verified`);
      return;
    }
    try {
      const before = await Promise.all(["LICENSE", "manifest.json"].map(file => readFile(path.join(actualPackage, file))));
      const result = build(directory);
      assert.notEqual(result.status, 0, "Linked package directory unexpectedly passed");
      assert.match(result.stderr, /Linked or invalid Skill directory/u);
      assert.deepEqual(await Promise.all(["LICENSE", "manifest.json"].map(file => readFile(path.join(actualPackage, file)))), before);
    } finally {
      await unlink(linked);
    }
  });
}

test("build can generate a missing packaged LICENSE without weakening path checks", async t => {
  const directory = await clone(t);
  await unlink(path.join(directory, "skill/electron-runtime-debug/LICENSE"));
  const result = build(directory);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(await readFile(path.join(directory, "skill/electron-runtime-debug/LICENSE")),
    await readFile(path.join(directory, "LICENSE")));
  const checked = build(directory, true);
  assert.equal(checked.status, 0, checked.stderr);
});

test("build accepts angle-bracketed reference targets containing spaces", async t => {
  const directory = await clone(t);
  const skill = path.join(directory, "skill/electron-runtime-debug");
  await writeFile(path.join(skill, "references/link target.md"), "# Space path target\n");
  await writeFile(path.join(skill, "SKILL.md"), (await readFile(path.join(skill, "SKILL.md"), "utf8")) +
    "\n[space path](<references/link target.md>)\n");
  const result = build(directory);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(JSON.parse(await readFile(path.join(skill, "manifest.json"), "utf8")).files["references/link target.md"]);
  const checked = build(directory, true);
  assert.equal(checked.status, 0, checked.stderr);
});

test("build reports invalid percent-encoding in a packaged reference", async t => {
  const directory = await clone(t);
  const skill = path.join(directory, "skill/electron-runtime-debug");
  await writeFile(path.join(skill, "SKILL.md"), (await readFile(path.join(skill, "SKILL.md"), "utf8")) +
    "\n[bad](bad%zz.md)\n");
  const result = build(directory);
  assert.notEqual(result.status, 0, "Invalid percent-encoding was accepted");
  assert.match(result.stderr, /Invalid percent-encoding/u);
});
