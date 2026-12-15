// Optional repository preflight: no endpoint access, provider execution or config writes.
import { readFile, realpath, stat } from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Small self-contained evaluator for the common npm engines.node range syntax.
// Unsupported or malformed ranges return null so callers leave the requirement unchecked.
function parsePartialVersion(text) {
  if (typeof text !== "string") return null;
  const value = text.trim();
  if (!value) return null;
  const match = /^v?(\d+|x|X|\*)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u.exec(value);
  if (!match) return null;
  const parts = match.slice(1, 4).filter(part => part !== undefined);
  const numbers = [];
  let wildcardSeen = false;
  for (const part of parts) {
    if (part === "x" || part === "X" || part === "*") {
      wildcardSeen = true;
      numbers.push(null);
      continue;
    }
    if (wildcardSeen || !/^(?:0|[1-9]\d*)$/u.test(part)) return null;
    numbers.push(Number(part));
  }
  const full = numbers.length === 3 && numbers.every(number => number !== null);
  const prerelease = match[4] ? match[4].split(".") : [];
  if (prerelease.length > 0 && !full) return null;
  return {
    major: numbers[0] ?? null,
    minor: numbers[1] ?? null,
    patch: numbers[2] ?? null,
    prerelease,
    full,
  };
}

function parseVersion(text) {
  const parsed = parsePartialVersion(text);
  return parsed?.full ? parsed : null;
}

function versionOf(major, minor, patch, prerelease = []) {
  return { major, minor, patch, prerelease, full: true };
}

function compareVersions(left, right) {
  for (const key of ["major", "minor", "patch"]) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1;
  }
  const a = left.prerelease;
  const b = right.prerelease;
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;
  if (!b.length) return -1;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if (index >= a.length) return -1;
    if (index >= b.length) return 1;
    const x = a[index];
    const y = b[index];
    const xNumeric = /^\d+$/u.test(x);
    const yNumeric = /^\d+$/u.test(y);
    if (xNumeric && yNumeric) {
      const xn = Number(x);
      const yn = Number(y);
      if (xn !== yn) return xn < yn ? -1 : 1;
    } else if (xNumeric) return -1;
    else if (yNumeric) return 1;
    else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function sameTuple(left, right) {
  return left.major === right.major && left.minor === right.minor && left.patch === right.patch;
}

function expandComparator(operator, partial) {
  const { major, minor, patch, prerelease, full } = partial;
  if (major === null) {
    if (operator === ">" || operator === "<") return [{ type: "none" }];
    return [{ type: "any" }];
  }
  const lower = versionOf(major, minor ?? 0, patch ?? 0, prerelease);
  const range = (from, to) => [
    { type: "op", operator: ">=", version: from },
    { type: "op", operator: "<", version: to },
  ];
  switch (operator) {
    case "":
    case "=":
      if (full) return [{ type: "op", operator: "=", version: lower }];
      if (minor !== null) return range(versionOf(major, minor, 0), versionOf(major, minor + 1, 0));
      return range(versionOf(major, 0, 0), versionOf(major + 1, 0, 0));
    case ">":
      if (full) return [{ type: "op", operator: ">", version: lower }];
      if (minor !== null) return [{ type: "op", operator: ">=", version: versionOf(major, minor + 1, 0) }];
      return [{ type: "op", operator: ">=", version: versionOf(major + 1, 0, 0) }];
    case ">=":
      return [{ type: "op", operator: ">=", version: lower }];
    case "<":
      if (full) return [{ type: "op", operator: "<", version: lower }];
      if (minor !== null) return [{ type: "op", operator: "<", version: versionOf(major, minor, 0) }];
      return [{ type: "op", operator: "<", version: versionOf(major, 0, 0) }];
    case "<=":
      if (full) return [{ type: "op", operator: "<=", version: lower }];
      if (minor !== null) return [{ type: "op", operator: "<", version: versionOf(major, minor + 1, 0) }];
      return [{ type: "op", operator: "<", version: versionOf(major + 1, 0, 0) }];
    case "^": {
      let upper;
      if (major > 0) upper = versionOf(major + 1, 0, 0);
      else if (minor === null) upper = versionOf(1, 0, 0);
      else if (minor > 0) upper = versionOf(0, minor + 1, 0);
      else if (patch === null) upper = versionOf(0, 1, 0);
      else upper = versionOf(0, 0, patch + 1);
      return range(lower, upper);
    }
    case "~":
    case "~>": {
      const upper = minor === null ? versionOf(major + 1, 0, 0) : versionOf(major, minor + 1, 0);
      return range(lower, upper);
    }
    default:
      return null;
  }
}

function parseNodeRange(range) {
  if (typeof range !== "string") return null;
  const value = range.trim();
  if (!value) return null;
  const branches = [];
  for (const rawBranch of value.split("||")) {
    if (!rawBranch.trim()) return null;
    const rawTokens = rawBranch.trim().split(/\s+/u);
    const tokens = [];
    for (let index = 0; index < rawTokens.length; index += 1) {
      let token = rawTokens[index];
      if (/^(?:>=|<=|~>|>|<|=|\^|~)$/u.test(token)) {
        index += 1;
        if (index >= rawTokens.length) return null;
        token += rawTokens[index];
      }
      tokens.push(token);
    }
    const comparators = [];
    for (const token of tokens) {
      const match = /^(>=|<=|~>|>|<|=|\^|~)?(.+)$/u.exec(token);
      if (!match) return null;
      const partial = parsePartialVersion(match[2]);
      if (!partial) return null;
      const expanded = expandComparator(match[1] ?? "", partial);
      if (!expanded) return null;
      comparators.push(...expanded);
    }
    if (comparators.length === 0) return null;
    branches.push(comparators);
  }
  if (branches.length === 0) return null;
  return { branches };
}

function testBranch(comparators, version) {
  if (version.prerelease.length > 0) {
    const allowed = comparators.some(comparator => comparator.type === "op" &&
      comparator.version.prerelease.length > 0 && sameTuple(comparator.version, version));
    if (!allowed) return false;
  }
  return comparators.every(comparator => {
    if (comparator.type === "any") return true;
    if (comparator.type === "none") return false;
    const compared = compareVersions(version, comparator.version);
    switch (comparator.operator) {
      case ">=": return compared >= 0;
      case ">": return compared > 0;
      case "<=": return compared <= 0;
      case "<": return compared < 0;
      case "=": return compared === 0;
      default: return false;
    }
  });
}

export function nodeSatisfiesRange(version, range) {
  const parsedVersion = parseVersion(version);
  const parsedRange = parseNodeRange(range);
  if (!parsedVersion || !parsedRange) return null;
  return parsedRange.branches.some(comparators => testBranch(comparators, parsedVersion));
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
  let nodeRequirementNote = null;
  if (metadata && metadata.nodeRange == null) {
    nodeRequirementNote = "Provider did not declare a Node engine range";
  } else if (metadata) {
    const evaluated = nodeSatisfiesRange(process.versions.node, metadata.nodeRange);
    if (evaluated === null) {
      nodeRequirementNote = "Declared Node engine range or current Node version could not be parsed";
    } else {
      nodeMatchesRange = evaluated;
      await check("node-version", () => {
        if (!nodeMatchesRange) throw new Error("Node does not satisfy the provider's declared engines.node range");
      });
    }
  }
  const mainUrl = await check("main-url", () => localEndpoint(options.mainUrl));
  const browserUrl = await check("browser-url", () => localEndpoint(options.browserUrl));
  if (mainUrl && browserUrl) await check("distinct-endpoints", () => {
    if (mainUrl === browserUrl) throw new Error("Main Inspector and renderer browserUrl must not be the same endpoint");
  });
  const passed = checks.every(item => item.passed);
  const warnings = [];
  if (metadata && nodeMatchesRange === null) {
    warnings.push(`${nodeRequirementNote}; Node compatibility was not evaluated; verify the selected version's requirements, do not assume compatibility or incompatibility`);
  }
  if (metadata && entryMatchesBin === null) {
    warnings.push("MCP bin mapping was not declared; confirm the actual entry from the selected version's documentation");
  }
  return {
    status: passed ? "STATIC_CHECKS_PASS" : "STATIC_CHECKS_FAIL",
    liveVerification: "NOT_PERFORMED",
    checks,
    nodeRequirement: { range: metadata?.nodeRange ?? null, checkPerformed: nodeMatchesRange !== null, matches: nodeMatchesRange },
    mcpEntryRole: { checkPerformed: entryMatchesBin !== null, matches: entryMatchesBin },
    warnings,
    ...(passed ? {
      declared: { profile, projectRoot, mainUrl, browserUrl,
        provider: { version: metadata.version, nodeRange: metadata.nodeRange ?? null },
        nodeVersion: process.versions.node },
      ...(metadata && entryMatchesBin === true && nodeMatchesRange === true ? {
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
      "Configuration previews require valid provider metadata, a declared matching MCP entry and a satisfied Node engine range; they do not prove the provider is safe or that the selected version accepts these arguments, so verify its actual --help and tools/schema",
      "Declared Node engine ranges are evaluated with a small bundled semver subset; missing or unparseable ranges are left unchecked and do not imply compatibility or incompatibility",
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

function samePath(left, right) {
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function invokedAsEntry(argv = process.argv) {
  if (import.meta.main !== undefined) return import.meta.main;
  if (!argv[1]) return false;
  let invoked;
  try { invoked = realpathSync(argv[1]); }
  catch { throw new Error("Cannot resolve the invoked script path"); }
  return samePath(invoked, realpathSync(fileURLToPath(import.meta.url)));
}

if (invokedAsEntry()) {
  try {
    const result = await checkAccess(argumentsFrom(process.argv.slice(2)));
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === "STATIC_CHECKS_PASS" ? 0 : 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
