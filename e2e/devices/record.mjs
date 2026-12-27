/* eslint-env node */
// The record of one run on one device: one JSON file, the same fields for every device. It is
// shown beside the items of the acceptance checklist as evidence. No record closes an item: a
// person does that.
//
// What a record may not hold: tokens, personal data, real documents. The journeys use made-up
// words, and the stand-in server or an isolated staging with made-up accounts (places.mjs).
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const RUNNER_VERSION = "2";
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
 * @param {object} o.flags    the flags this person was given
 * @param {object[]} o.known  every check this run is expected to give (journey.mjs, checks): one
 *                            that never came is written down as "not-run", with its own reason
 *                            (`cannot`) where this place or device cannot give it
 * @param {object} o.place    where it runs: { environment, api, isolation } (places.mjs)
 */
export async function startRecord({ out, name, app, flags, known, place, otherHeavyJobs = null }) {
  const started = new Date();
  const run_id = `${started.toISOString().replace(/[-:]|\.\d+/g, "")}-${name}-${crypto.randomBytes(3).toString("hex")}`;
  const checks = [];
  const outside = new Set();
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
    /** Every address a page asked for that is not the site itself: kept, never dropped. */
    outside(addresses) {
      addresses.forEach((address) => outside.add(address));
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
    /** Writes the file. True when every check that can be made here is there and passed. */
    finish(reason = "the run stopped before this check") {
      known.filter((k) => !checks.some((c) => c.id === k.id)).forEach(({ cannot, ...k }) => record.check({ ...k, result: "not-run", message: cannot || reason }));
      const all = {
        run_id, started_at: started.toISOString(), finished_at: new Date().toISOString(), runner_version: RUNNER_VERSION,
        app, api: place.api, flags, environment: place.environment, ...(place.isolation ? { isolation: place.isolation } : {}), ...where,
        checks, outside_addresses_asked_for: [...outside].sort(), load,
      };
      fs.writeFileSync(path.join(out, `${run_id}.json`), `${JSON.stringify(all, null, 1)}\n`);
      const count = (r) => checks.filter((c) => c.result === r).length;
      console.log(`[${name}] ${count("pass")} of ${checks.length} passed, ${count("fail")} failed, ${count("error")} stopped by an error, ${count("not-run")} not run`);
      if (outside.size) console.log(`[${name}] asked for addresses outside: ${[...outside].join(", ")}`);
      // What this place or device cannot check is in the record as not run; it does not make the run fail.
      const cannot = new Set(known.filter((k) => k.cannot).map((k) => k.id));
      return checks.every((c) => c.result === "pass" || (c.result === "not-run" && cannot.has(c.id)));
    },
  };
  return record;
}
