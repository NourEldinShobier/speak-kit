// `pnpm logs`: reads the newest run file of the dev app (<data folder>/logs/run-<id>.ndjson, the real folder unless --isolated, written by src/main/log.ts) and prints what went wrong.
//   pnpm logs [--dir <logs folder>] [--run <id>] [--level warn|error] [--last <n>] [--follow]
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { devDataDir, devMode } from "./dev-lib.mjs";
import { analyze, followLines, formatReport, parseArgs, pickRunFile } from "./logs-lib.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
let opts;
try {
  opts = parseArgs(process.argv.slice(2), path.join(devDataDir(devMode(process.argv.slice(2), process.env), repo, process.env), "logs"));
} catch (e) {
  console.error(`pnpm logs: ${e.message}`);
  process.exit(2);
}

const newest = () => {
  let files;
  try {
    files = readdirSync(opts.dir).map((name) => ({ name, modified: statSync(path.join(opts.dir, name)).mtimeMs }));
  } catch {
    return null;
  }
  return pickRunFile(files, opts.run);
};

let name = newest();
if (!name) {
  console.error(`pnpm logs: no run file in ${opts.dir} (start the app with pnpm dev first)`);
  process.exit(1);
}
const file = () => path.join(opts.dir, name);
console.log(formatReport(analyze(readFileSync(file(), "utf8"), opts), { file: name, level: opts.level }));

if (opts.follow) {
  console.log(`\n-- following ${name} (Ctrl+C to stop) --`);
  let offset = statSync(file()).size;
  let rest = "";
  setInterval(() => {
    const latest = opts.run ? name : newest(); // a restarted session starts a new file
    if (latest && latest !== name) {
      name = latest;
      offset = 0;
      rest = "";
      console.log(`-- now following ${name} --`);
    }
    let size;
    try {
      size = statSync(file()).size;
    } catch {
      return;
    }
    if (size < offset) offset = 0;
    if (size === offset) return;
    const fd = openSync(file(), "r");
    const buf = Buffer.alloc(size - offset);
    try {
      readSync(fd, buf, 0, buf.length, offset);
    } finally {
      closeSync(fd);
    }
    offset = size;
    const next = followLines(buf.toString("utf8"), rest, opts.level);
    rest = next.rest;
    for (const l of next.out) console.log(l);
  }, 500);
}
