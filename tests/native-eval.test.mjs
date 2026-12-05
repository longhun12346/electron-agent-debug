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
