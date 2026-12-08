// Optional repository preflight: no endpoint access, provider execution or config writes.
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const baselineVersion = "1.15.0";
const baselineNodeRange = "^20.19.0 || ^22.12.0 || >=23";

// Only evaluates this known engine expression; not a generic semver-range parser.
export function supportedNode(version) {
  if (!/^\d+\.\d+\.\d+$/u.test(version)) return false;
  const [major, minor] = version.split(".").map(Number);
  return major >= 23 || major === 22 && minor >= 12 || major === 20 && minor >= 19;
}

export function localEndpoint(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Endpoint must be an explicit local HTTP URL"); }
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Endpoint must use a loopback IP, HTTP, and no credentials, path, query or fragment");
  }
  return url.href;
}

async function providerMetadata(entry) {
  let directory = path.dirname(entry);
  // The installed generated entry may be several directories below package.json.
  for (let depth = 0; depth < 10; depth += 1) {
    const file = path.join(directory, "package.json");
    try {
      const size = await stat(file);
      if (size.size > 65_536) throw new Error("Provider metadata is unexpectedly large");
      const pkg = JSON.parse(await readFile(file, "utf8"));
      if (pkg.name === "chrome-devtools-mcp") {
        if (typeof pkg.version !== "string" ||
          !/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?(?:\+[a-z0-9.-]+)?$/iu.test(pkg.version)) {
          throw new Error("Provider version metadata is invalid");
        }
        const nodeRange = pkg.engines?.node;
        if (nodeRange != null && (typeof nodeRange !== "string" || !nodeRange.trim())) {
          throw new Error("Provider Node engine metadata is invalid");
        }
        const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.["chrome-devtools-mcp"];
        let entryMatchesBin = null;
        if (bin !== undefined) {
          if (typeof bin !== "string" || !bin.trim()) throw new Error("Provider MCP bin metadata is invalid");
          const declared = path.resolve(directory, bin);
          const relative = path.relative(directory, declared);
          if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
            throw new Error("Provider MCP bin escapes the package");
          }
          try { entryMatchesBin = path.relative(await realpath(declared), entry) === ""; }
          catch { throw new Error("Declared MCP entry cannot be resolved"); }
        }
        return { version: pkg.version, nodeRange, entryMatchesBin };
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw new Error("Cannot validate provider package metadata");
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  throw new Error("No chrome-devtools-mcp package metadata found above the supplied entry");
}

export async function checkAccess(options) {
  const checks = [];
  async function check(id, run) {
    try {
      const value = await run();
      checks.push({ id, passed: true });
      return value;
    } catch (error) {
      checks.push({ id, passed: false, reason: error.code ? `Cannot validate supplied input (${error.code})` : error.message });
    }
  }
  const profile = await check("profile", () => {
    if (!["ui", "diagnostic"].includes(options.profile)) throw new Error("Profile must be ui or diagnostic");
    return options.profile;
  });
  const projectRoot = await check("project-root", async () => {
    const root = await realpath(options.projectRoot);
    if (!(await stat(root)).isDirectory()) throw new Error("Project root must be a directory");
    return root;
  });
  const entry = await check("mcp-entry", async () => {
    const file = await realpath(options.mcpEntry);
    if (!(await stat(file)).isFile()) throw new Error("Supply an installed MCP entry file");
    return file;
  });
  const metadata = entry && await check("provider-version", () => providerMetadata(entry));
  const entryMatchesBin = metadata?.entryMatchesBin ?? null;
  if (entryMatchesBin !== null) await check("mcp-entry-role", () => {
    if (!entryMatchesBin) throw new Error("Supplied entry is not the provider's declared MCP command");
  });
  let nodeMatchesRange = null;
  if (metadata?.nodeRange === baselineNodeRange) {
    nodeMatchesRange = supportedNode(process.versions.node);
    await check("node-version", () => {
      if (!nodeMatchesRange) throw new Error(`Node does not satisfy the declared provider range ${baselineNodeRange}`);
    });
  }
  const mainUrl = await check("main-url", () => localEndpoint(options.mainUrl));
  const browserUrl = await check("browser-url", () => localEndpoint(options.browserUrl));
  if (mainUrl && browserUrl) await check("distinct-endpoints", () => {
    if (mainUrl === browserUrl) throw new Error("Main Inspector and renderer browserUrl must not be the same endpoint");
  });
  const passed = checks.every(item => item.passed);
  const baselineMatches = Boolean(metadata?.version === baselineVersion && metadata?.nodeRange === baselineNodeRange);
  const warnings = [];
  if (metadata && !baselineMatches) {
    warnings.push("Provider differs from the tested baseline; verify its CLI options, tools/schema and safety controls before configuration");
  }
  if (metadata && nodeMatchesRange === null) {
    warnings.push("Node engine range was not evaluated; verify the selected version's requirements, do not assume compatibility or incompatibility");
  }
  if (metadata && entryMatchesBin === null) {
    warnings.push("MCP bin mapping was not declared; confirm the actual entry from the selected version's documentation");
  }
  return {
    status: passed ? "STATIC_CHECKS_PASS" : "STATIC_CHECKS_FAIL",
    liveVerification: "NOT_PERFORMED",
    checks,
    providerBaseline: { version: baselineVersion, nodeRange: baselineNodeRange, matches: baselineMatches },
    nodeRequirement: { range: metadata?.nodeRange ?? null, checkPerformed: nodeMatchesRange !== null, matches: nodeMatchesRange },
    mcpEntryRole: { checkPerformed: entryMatchesBin !== null, matches: entryMatchesBin },
    warnings,
    ...(passed ? {
      declared: { profile, projectRoot, mainUrl, browserUrl,
        provider: { version: metadata.version, nodeRange: metadata.nodeRange ?? null },
        nodeVersion: process.versions.node },
      ...(baselineMatches && entryMatchesBin ? {
        rendererConfigPreview: {
          command: await realpath(process.execPath),
          args: [entry, "--browserUrl", browserUrl, "--workspace", projectRoot,
            "--no-experimental-devtools", ...(profile === "ui" ? ["--no-javascript-evaluation"] : []),
            "--no-usage-statistics", "--no-performance-crux"],
          env: { CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: "1" },
        },
      } : {}),
    } : {}),
    limitations: [
      "No endpoint was contacted; port roles and process ownership are declarations until native checks",
      "Persistent stdin, MCP availability, effective permissions and business behavior are not verified",
      "Metadata checks do not authenticate the provider; this is not a runtime security boundary",
      "Configuration previews are limited to the tested baseline and a declared MCP entry; other versions require explicit capability checks",
      "Unrecognized or missing Node engine ranges are not evaluated; no general semver parser is bundled",
    ],
  };
}

function argumentsFrom(args) {
  const names = new Map([["--project-root", "projectRoot"], ["--mcp-entry", "mcpEntry"],
    ["--main-url", "mainUrl"], ["--browser-url", "browserUrl"], ["--profile", "profile"]]);
  const options = { projectRoot: process.cwd(), profile: "ui" };
  const seen = new Set();
  for (let i = 0; i < args.length; i += 2) {
    const name = names.get(args[i]);
    if (!name || seen.has(name) || !args[i + 1] || args[i + 1].startsWith("--")) {
      throw new Error("Use --project-root, --mcp-entry, --main-url, --browser-url and --profile, each at most once");
    }
    seen.add(name);
    options[name] = args[i + 1];
  }
  if (!options.mcpEntry || !options.mainUrl || !options.browserUrl) throw new Error("MCP entry and both endpoint URLs are required");
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const result = await checkAccess(argumentsFrom(process.argv.slice(2)));
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === "STATIC_CHECKS_PASS" ? 0 : 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
