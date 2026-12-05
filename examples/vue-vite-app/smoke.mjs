import { scenarioOptions, runRuntimeScenario } from "./scenarios/runtime.mjs";
import { recoveryNames, runRecoveryScenario } from "./scenarios/recovery.mjs";

const names = process.argv.length > 2 ? process.argv.slice(2) : [...Object.keys(scenarioOptions), ...recoveryNames];
for (const name of names) {
  if (!Object.hasOwn(scenarioOptions, name) && !recoveryNames.includes(name)) throw new Error(`Unknown new-runtime scenario: ${name}`);
}
const results = [];
for (const name of names) {
  console.log(`Running official-tool scenario: ${name}`);
  if (recoveryNames.includes(name)) await runRecoveryScenario(name);
  else await runRuntimeScenario(name);
  results.push({ name, status: "passed" });
}
console.log(JSON.stringify({
  scope: "Scripted official-provider/Electron regression; not autonomous Agent validation",
  passed: results.length, failed: 0, skipped: 0, results,
}));
