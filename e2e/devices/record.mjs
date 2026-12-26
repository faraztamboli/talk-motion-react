/* eslint-env node */
// The record of one run on one device: one JSON file, the same fields for every device. It is
// shown beside the items of the acceptance checklist as evidence. No record closes an item: a
// person does that.
//
// What a record may not hold: tokens, personal data, real documents. The journeys use made-up
// words and the stand-in server only.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const RUNNER_VERSION = "1";
const RESULTS = ["pass", "fail", "error", "not-run"];

const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

/** One hash for a whole build: every file's name and content, in the order of their names. */
export function hashBuild(dist) {
  const files = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : files.push(path.join(dir, e.name))));
  walk(dist);
  const lines = files.map((f) => `${path.relative(dist, f).split(path.sep).join("/")} ${sha256(fs.readFileSync(f))}`).sort();
  return sha256(lines.join("\n"));
}

/** The commit the code here is at, and whether anything in it was changed. */
export function sourceState(root) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  return { repo: path.basename(git("config", "--get", "remote.origin.url"), ".git"), commit: git("rev-parse", "HEAD"), dirty: git("status", "--porcelain") !== "" };
}

/** How busy the processors are over half a second, in percent. */
async function busy() {
  const sum = () => os.cpus().reduce((a, c) => ({ idle: a.idle + c.times.idle, all: a.all + Object.values(c.times).reduce((x, y) => x + y, 0) }), { idle: 0, all: 0 });
  const before = sum();
  await new Promise((r) => setTimeout(r, 500));
  const after = sum();
  return Math.round(100 * (1 - (after.idle - before.idle) / Math.max(1, after.all - before.all)));
}

/**
 * @param {object} o
 * @param {string} o.out      the folder for the record and its files
 * @param {string} o.name     the target's name (targets.mjs), used for the file name only
 * @param {object} o.app      { repo, commit, dirty, build_sha256 }
 * @param {object} o.flags    the flags the stand-in server gave
 * @param {string[]} o.known  every check id this run is expected to give: one that never came is
 *                            written down as "not-run"
 * @param {string[]} o.items  the checklist items those checks are about, for the ones that never came
 * @param {string} o.notCovered  what the journey leaves out of them
 */
export async function startRecord({ out, name, app, flags, known, items = [], notCovered = null, otherHeavyJobs = null }) {
  const started = new Date();
  const run_id = `${started.toISOString().replace(/[-:]|\.\d+/g, "")}-${name}-${crypto.randomBytes(3).toString("hex")}`;
  const checks = [];
  const load = { cpu_percent_start: await busy(), other_heavy_jobs: otherHeavyJobs };
  let where = { target: null, settings: null };
  fs.mkdirSync(out, { recursive: true });

  const record = {
    run_id,
    /** What the browser or the driver said about itself (targets.mjs, detect). */
    found({ target, seen }) {
      where = {
        target,
        settings: {
          viewport: seen.viewport, scale: seen.scale, language: seen.language, theme: seen.theme, text_scale: seen.textScale,
          reduced_motion: seen.reduced, forced_colors: seen.forced,
        },
      };
    },
    /** `covers`: "full" or "part" of the checklist items; for "part", what is not covered. */
    check({ id, items = [], covers = "part", notCovered = null, result, steps = [], message = "", files = [] }) {
      if (!RESULTS.includes(result)) throw new Error(`${id}: unknown result ${result}`);
      if (items.length && covers === "part" && !notCovered) throw new Error(`${id}: say what is not covered`);
      if (checks.some((c) => c.id === id)) throw new Error(`${id} was recorded twice`);
      checks.push({
        id, checklist_items: items, covers, what_is_not_covered: notCovered, result, steps, message,
        files: files.map((f) => ({ path: path.basename(f), sha256: sha256(fs.readFileSync(f)), type: f.endsWith(".png") ? "image/png" : "application/octet-stream" })),
      });
      console.log(`${result.toUpperCase().padEnd(7)} [${name}] ${id}${message ? `  (${message})` : ""}`);
      return result === "pass";
    },
    /** Writes the file. True when every expected check is there and passed. */
    finish(reason = "the run stopped before this check") {
      known.filter((id) => !checks.some((c) => c.id === id)).forEach((id) => record.check({ id, items, notCovered, result: "not-run", message: reason }));
      const all = {
        run_id, started_at: started.toISOString(), finished_at: new Date().toISOString(), runner_version: RUNNER_VERSION,
        app, api: { commit: "stand-in" }, flags, environment: "stand-in", ...where, checks, load,
      };
      fs.writeFileSync(path.join(out, `${run_id}.json`), `${JSON.stringify(all, null, 1)}\n`);
      const count = (r) => checks.filter((c) => c.result === r).length;
      console.log(`[${name}] ${count("pass")} of ${checks.length} passed, ${count("fail")} failed, ${count("error")} stopped by an error, ${count("not-run")} not run`);
      return count("pass") === checks.length;
    },
  };
  return record;
}
