import { scenarioOptions, runRuntimeScenario } from "./scenarios/runtime.mjs";
import { recoveryNames, runRecoveryScenario } from "./scenarios/recovery.mjs";
import { advancedNames, runAdvancedScenario } from "./scenarios/advanced.mjs";

const names = process.argv.length > 2 ? process.argv.slice(2) : [...Object.keys(scenarioOptions), ...recoveryNames, ...advancedNames];
for (const name of names) {
  if (!Object.hasOwn(scenarioOptions, name) && !recoveryNames.includes(name) && !advancedNames.includes(name)) {
    throw new Error(`Unknown new-runtime scenario: ${name}`);
  }
}
const results = [];
for (const name of names) {
  console.log(`Running official-tool scenario: ${name}`);
  try {
    if (advancedNames.includes(name)) await runAdvancedScenario(name, { artifactRoot: process.env.E2E_ARTIFACT_ROOT });
    else if (recoveryNames.includes(name)) await runRecoveryScenario(name);
    else await runRuntimeScenario(name);
    results.push({ name, status: "passed" });
  } catch (error) {
    results.push({ name, status: "failed", error: error.message });
    console.error(error);
    break; // Unexecuted cases are not skipped or passed.
  }
}
const failed = results.filter(result => result.status === "failed").length;
console.log(JSON.stringify({
  scope: "Scripted official-provider/Electron regression; not autonomous Agent validation",
  passed: results.filter(result => result.status === "passed").length, failed, skipped: 0,
  notRun: names.slice(results.length), results,
}));
process.exitCode = failed ? 1 : 0;
