import { startApp } from "../vue-vite-app/support.mjs";

// Lifecycle setup only: no MCP calls or old service prepares the Agent's evidence.
export async function startScenarioApp(scenario) {
  const app = await startApp(scenario.app);
  return { app, endpoints: { mainUrl: app.mainUrl, browserUrl: app.rendererUrl }, stop: () => app.stop() };
}
