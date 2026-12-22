// Dependency policy: exact versions through the pnpm catalog, a 7-day release age, and no unpinned tool runs.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs, readJson, report } from "./check-lib.mjs";

const exact = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$|^npm:.+@\d+\.\d+\.\d+(?:-[\w.-]+)?$/;
const { root } = parseArgs(process.argv.slice(2));
const problems = [];

const manifests = ["package.json"];
for (const group of ["apps", "packages", "tools"]) {
  const dir = path.join(root, group);
  if (existsSync(dir)) for (const d of readdirSync(dir)) if (existsSync(path.join(dir, d, "package.json"))) manifests.push(`${group}/${d}/package.json`);
}
if (existsSync(path.join(root, "e2e/package.json"))) manifests.push("e2e/package.json");

const workspaceYaml = readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf8").replace(/\r/g, "");
const age = workspaceYaml.match(/^minimumReleaseAge:\s*(\d+)/m);
if (!age || Number(age[1]) < 10080) problems.push("pnpm-workspace.yaml: minimumReleaseAge must be at least 10080 (7 days, in minutes)");

const catalog = {};
const block = workspaceYaml.match(/^catalog:\n((?:[ \t]+.*\n?)*)/m);
for (const line of block?.[1].split("\n") ?? []) {
  const m = line.match(/^\s+"?([^":]+)"?:\s*"?([^"\s]+)"?\s*$/);
  if (m) catalog[m[1]] = m[2];
}
for (const [name, spec] of Object.entries(catalog)) if (!exact.test(spec)) problems.push(`catalog ${name}: "${spec}" is not an exact version`);

const rootPkg = readJson(path.join(root, "package.json"));
if (!rootPkg.packageManager) problems.push("package.json: packageManager is not pinned");
for (const [name, cmd] of Object.entries(rootPkg.scripts ?? {}))
  if (/\bdlx\b|\bnpx\b/.test(cmd)) problems.push(`package.json script ${name}: runs an unpinned tool (${cmd}); add it as a dev dependency`);

function checkSpec(file, name, spec) {
  if (spec.startsWith("workspace:")) return;
  if (spec === "catalog:") {
    if (!(name in catalog)) problems.push(`${file}: ${name} uses catalog: but is not in the catalog`);
  } else if (!exact.test(spec)) {
    problems.push(`${file}: ${name} "${spec}" is not an exact version; use the catalog`);
  }
}
for (const m of manifests) {
  const pkg = readJson(path.join(root, m));
  for (const k of ["dependencies", "devDependencies", "optionalDependencies"]) {
    for (const [name, spec] of Object.entries(pkg[k] ?? {})) checkSpec(m, name, spec);
  }
}
// Deep modules: code outside apps/desktop/src/main/<module>/ imports it only through <module>/index.ts (tests are exempt).
const deepModules = ["dictation", "meetings"];
const mainDir = path.join(root, "apps/desktop/src/main");
function* sources(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* sources(full);
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) yield full;
  }
}
if (existsSync(mainDir)) {
  for (const file of sources(path.join(root, "apps/desktop/src"))) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)"(\.[^"]*)"/g)) {
      const target = path.resolve(path.dirname(file), m[1]);
      for (const mod of deepModules) {
        const base = path.join(mainDir, mod);
        const inside = file.startsWith(base + path.sep);
        if (!inside && target.startsWith(base + path.sep)) problems.push(`${path.relative(root, file)}: imports ${m[1]}; import "${mod}" (its index.ts) instead`);
      }
    }
  }
}
report("check-deps", problems);
