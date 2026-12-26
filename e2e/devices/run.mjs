/* eslint-env node */
// Runs the portable journeys on one or more devices, one after the other, and writes a record
// for each (record.mjs). Everything is served from this computer by a stand-in server; nothing
// here reaches staging, production or any other site.
//
//   node e2e/devices/run.mjs                               the usual targets
//   node e2e/devices/run.mjs chrome-desktop android-chrome only these (targets.mjs)
//   node e2e/devices/run.mjs --dist <dir>                  a build made by an earlier run of this
//   node e2e/devices/run.mjs --list
//
// The records and pictures: e2e/devices/.output/. A target this computer does not have gives a
// record in which every check is "not-run".
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as confirmedFacts from "./confirmed-facts.mjs";
import * as replySurvives from "./reply-survives.mjs";
import { hashBuild, sourceState, startRecord } from "./record.mjs";
import { NotHere, TARGETS, openTarget } from "./targets.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const OUT = path.join(HERE, ".output");
const JOURNEYS = [replySurvives, confirmedFacts];

const args = process.argv.slice(2);
if (args.includes("--list")) {
  Object.entries(TARGETS).forEach(([name, t]) => console.log(`${name}${t.usual ? "  (usual)" : ""}`));
  process.exit(0);
}
const at = args.indexOf("--dist");
const given = at >= 0 ? path.resolve(args.splice(at, 2)[1]) : null;
const wanted = args.length ? args : Object.keys(TARGETS).filter((name) => TARGETS[name].usual);
const unknown = wanted.filter((name) => !TARGETS[name]);
if (unknown.length) {
  console.error(`Unknown target: ${unknown.join(", ")}. One of ${Object.keys(TARGETS).join(", ")}.`);
  process.exit(2);
}

/** The build, and what it was made from. A build that cannot prove that counts as changed. */
function build() {
  const dist = given || path.join(OUT, "dist");
  const note = `${dist}.json`;
  if (given) {
    const build_sha256 = hashBuild(dist);
    const from = fs.existsSync(note) ? JSON.parse(fs.readFileSync(note, "utf8")) : null;
    if (from?.build_sha256 === build_sha256) return { dist, app: from };
    console.log(`${dist} has no matching ${path.basename(note)}: its record is marked "dirty"`);
    return { dist, app: { ...sourceState(ROOT), commit: null, dirty: true, build_sha256 } };
  }
  console.log("building the app...");
  const source = sourceState(ROOT);
  const made = spawnSync(process.execPath, [path.join(ROOT, "node_modules", "vite", "bin", "vite.js"), "build", "--outDir", dist, "--emptyOutDir", "--logLevel", "error"], { cwd: ROOT, stdio: "inherit" });
  if (made.status !== 0) throw new Error("the build failed");
  // Changed while it was being built: it is not that commit either.
  const app = { ...source, dirty: source.dirty || sourceState(ROOT).dirty, build_sha256: hashBuild(dist) };
  fs.writeFileSync(note, `${JSON.stringify(app, null, 1)}\n`);
  return { dist, app };
}

fs.mkdirSync(OUT, { recursive: true });
const { dist, app } = build();
let fine = true;
for (const name of wanted) {
  const settings = { theme: TARGETS[name].theme || "light", textSize: TARGETS[name].textSize || null };
  for (const journey of JOURNEYS) {
    const record = await startRecord({ out: OUT, name, app, flags: journey.flags, known: journey.checks, items: journey.items, notCovered: journey.notCovered, otherHeavyJobs: process.env.OTHER_HEAVY_JOBS || null });
    let target;
    let reason;
    try {
      target = await openTarget(name);
      await journey.run({ target, dist, record, out: OUT, settings });
    } catch (ex) {
      reason = ex instanceof NotHere ? ex.message : `could not start: ${ex.message.split("\n")[0]}`;
    } finally {
      await target?.close().catch(() => {});
    }
    fine = record.finish(reason) && fine;
  }
}
console.log(`Records and pictures: ${OUT}`);
process.exit(fine ? 0 : 1);
