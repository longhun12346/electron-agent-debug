import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../examples/native-eval/", import.meta.url);
const evals = JSON.parse(readFileSync(new URL("evals.json", root), "utf8"));

test("native evaluation artifacts are complete, distinct and not tied to removed tools", () => {
  assert.deepEqual(evals.skills, ["electron-runtime-debug"]);
  assert.equal(new Set(evals.evaluations.map(item => item.id)).size, evals.evaluations.length);
  for (const item of evals.evaluations) {
    for (const key of ["query", "setup", "root_cause"]) assert.ok(item[key]?.length > 20, `${item.id}: ${key}`);
    assert.ok(item.expected_behavior.length > 0);
    assert.ok(item.must_not.length > 0);
    assert.ok(item.posix.expected_behavior.length > 0);
    assert.ok(!JSON.stringify(item).includes("electron_"), `${item.id}: removed runtime tool still required`);
    for (const file of [...item.files, ...(item.posix.files ?? [])]) {
      assert.ok(existsSync(new URL(file, root)), `${item.id}: ${file}`);
    }
  }
});

test("native source still contains the intentional defects being evaluated", () => {
  const source = readFileSync(new URL("native/native_eval.cpp", root), "utf8");
  assert.match(source, /if \(sub == 0\) break;/u);
  assert.ok(source.includes("GetFileAttributesA"));
  assert.ok(source.includes("std::min(requested, 64)"));
  assert.ok(source.includes("to_file_system_encoding(path)"));
});

test("native evaluation package-lock.json exists, parses and matches package.json", () => {
  const lockPath = new URL("package-lock.json", root);
  assert.ok(existsSync(lockPath), "examples/native-eval/package-lock.json is required for npm ci");
  const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.packages?.[""]?.name, pkg.name);
  assert.deepEqual(lock.packages?.[""]?.dependencies, pkg.dependencies);
  assert.deepEqual(lock.packages?.[""]?.devDependencies, pkg.devDependencies);
  assert.ok(lock.packages["node_modules/koffi"]?.version, "lockfile must resolve koffi");
});

test("native evaluation CI installs from the lockfile with npm ci", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/native-eval.yml", root), "utf8");
  assert.match(workflow, /working-directory:\s*examples\/native-eval/u);
  assert.match(workflow, /^\s*run:\s*npm ci\b/mu);
  assert.doesNotMatch(workflow, /^\s*run:\s*npm install\b/mu);
});
