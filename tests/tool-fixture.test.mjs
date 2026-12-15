import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { RendererFixture } from "../examples/vue-vite-app/tool-fixture.mjs";
import { advancedNames, initialWindowReady } from "../examples/vue-vite-app/scenarios/advanced.mjs";
import { changedInspectorEndpoint } from "../examples/vue-vite-app/scenarios/recovery.mjs";

async function fakeCli(t, source) {
  const directory = await mkdtemp(path.join(tmpdir(), "electron-tool-driver-test-"));
  t.after(async () => {
    const actual = await realpath(directory);
    assert.equal(path.dirname(actual).toLowerCase(), (await realpath(tmpdir())).toLowerCase());
    assert.ok(path.basename(actual).startsWith("electron-tool-driver-test-"));
    await rm(actual, { recursive: true, force: true });
  });
  const file = path.join(directory, "fake-cli.mjs");
  await writeFile(file, source);
  return file;
}

test("the regression driver rejects missing and ambiguous same-title pages", () => {
  const fixture = new RendererFixture("unused-in-this-unit-test");
  fixture.command = () => "1: Task Board (http://localhost/#/)\n2: Task Board (http://localhost/#/)\n";
  assert.throws(() => fixture.page(), /exactly one/u);
  fixture.command = () => "1: Task Board (http://localhost/#/)\n";
  assert.equal(fixture.page(), 1);
  fixture.command = () => "2: Settings - Task Board (http://localhost/#/settings)\n";
  assert.throws(() => fixture.page(), /exactly one/u);
});

test("the regression driver preserves a failed tool's stdout and explicit page identity", async t => {
  const entry = await fakeCli(t, 'console.log("Access denied: fixture path"); process.exitCode=1;');
  const fixture = new RendererFixture(entry);
  assert.throws(() => fixture.command("take_screenshot", ["7", "--filePath", "fixture.png"]),
    /Access denied: fixture path/u);
  assert.equal(fixture.calls.length, 1);
  assert.equal(fixture.calls[0].ok, false);
  assert.equal(fixture.calls[0].args.pageId, 7);
  assert.ok(fixture.calls[0].text.includes("Access denied"));
});

test("dialog and keyboard regression retain action/text and explicit page identity", async t => {
  const entry = await fakeCli(t, 'console.log("Successfully accepted the dialog");');
  const fixture = new RendererFixture(entry);
  fixture.command("handle_dialog", ["9", "accept"]);
  assert.deepEqual(fixture.calls[0].args, { pageId: 9, action: "accept" });
  assert.equal(fixture.calls[0].ok, true);
  fixture.command("type_text", ["9", "guest-中文"]);
  assert.deepEqual(fixture.calls[1].args, { pageId: 9, text: "guest-中文" });
  fixture.command("select_page", ["9", "--bringToFront=true"]);
  assert.deepEqual(fixture.calls[2].args, { pageId: 9, bringToFront: true });
});

test("additional native-host rubrics map to distinct real-tool scenarios, not claimed passes", async () => {
  const rubrics = JSON.parse(await readFile(new URL("../examples/host-e2e/advanced-evals.json", import.meta.url), "utf8"));
  const ids = rubrics.evaluations.map(item => item.id);
  // Six tool-mapped advanced scenarios plus the manual prerequisite-missing rubric.
  assert.deepEqual(ids, [...advancedNames, "prerequisite-missing"]);
  assert.equal(new Set(ids).size, ids.length);
  for (const item of rubrics.evaluations) {
    assert.ok(item.query.length > 20);
    assert.ok(item.expected.length >= 3);
    assert.equal(Object.hasOwn(item, "status"), false, "a rubric must not claim an unexecuted result");
  }
});

test("CLI lifecycle calls have a distinct budget without widening business calls", () => {
  const fixture = new RendererFixture("unused-in-this-unit-test");
  const calls = [];
  fixture.command = (name, args = [], timeout) => calls.push({ name, timeout });
  fixture.start("http://127.0.0.1:9999");
  fixture.stop();
  assert.ok(calls.every(call => call.timeout >= 80_000), "lifecycle budget must cover upstream wait phases");
});

test("initial renderer tool startup requires an observed ready owned window", () => {
  const ready = { id: 1, visible: true, minimized: false, url: "http://localhost:5173/#/" };
  assert.equal(initialWindowReady([ready]), true);
  for (const windows of [[], [ready, { ...ready, id: 2 }], [{ ...ready, visible: false }],
    [{ ...ready, minimized: true }], [{ ...ready, url: "" }]]) {
    assert.equal(initialWindowReady(windows), false);
  }
});

test("restart discovery never reattaches the old or ambiguous Inspector endpoint", () => {
  const old = "ws://127.0.0.1:9999/old-runtime", fresh = "ws://127.0.0.1:9999/new-runtime";
  assert.equal(changedInspectorEndpoint([{ webSocketDebuggerUrl: fresh }], old), fresh);
  for (const targets of [undefined, [], [{ webSocketDebuggerUrl: old }],
    [{ webSocketDebuggerUrl: old }, { webSocketDebuggerUrl: fresh }], [{}]]) {
    assert.equal(changedInspectorEndpoint(targets, old), undefined);
  }
});
