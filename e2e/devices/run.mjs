/* eslint-env node */
// Runs the portable journeys on one or more devices, one after the other, and writes a record
// for each (record.mjs).
//
//   node e2e/devices/run.mjs                               every journey on the usual targets
//   node e2e/devices/run.mjs chrome-desktop android-chrome only these targets (targets.mjs)
//   node e2e/devices/run.mjs --journeys keyboard,document  only these journeys
//   node e2e/devices/run.mjs --dist <dir>                  a build made by an earlier run of this
//   ... --dist-signs <dir>                                 the same, of the build for signing: in it
//                                                          the hand tracker and the sign model are
//                                                          stand-ins (signs.vite.config.mjs)
//   node e2e/devices/run.mjs --list
//
// Where (places.mjs). Without a word about it, everything is served from this computer by a
// stand-in server and no other site is reached. Against an isolated staging on this computer:
//
//   ... --environment staging --base-url http://localhost:48200 --people <file.mjs> [--dist <dir>]
//
// There, --dist is the build that the staging serves: it is compared with what it really serves,
// and without it the record cannot say which commit the pages are from.
//
// The records and pictures: e2e/devices/.output/, or --out <dir>. What this computer, this device
// or this place cannot check is in the record as "not-run", with the reason.
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import community from "./journeys/community.mjs";
import communityDesk from "./journeys/community-desk.mjs";
import confirmedFacts from "./journeys/confirmed-facts.mjs";
import document from "./journeys/document.mjs";
import keyboard from "./journeys/keyboard.mjs";
import lessonLater from "./journeys/lesson-later.mjs";
import signGames from "./journeys/sign-games.mjs";
import replySurvives from "./journeys/reply-survives.mjs";
import showLarge from "./journeys/show-large.mjs";
import signDictionary from "./journeys/sign-dictionary.mjs";
import startConversation from "./journeys/start-conversation.mjs";
import unrecognisedSign from "./journeys/unrecognised-sign.mjs";
import whoCanWatch from "./journeys/who-can-watch.mjs";
import { checkBaseUrl, staging, standIn } from "./places.mjs";
import { hashBuild, sourceState, startRecord } from "./record.mjs";
import { NotHere, TARGETS, hasKeyboard, openTarget } from "./targets.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const JOURNEYS = [startConversation, replySurvives, showLarge, keyboard, document, confirmedFacts, unrecognisedSign, signDictionary, lessonLater, signGames, whoCanWatch, community, communityDesk];

const stop = (words) => {
  console.error(words);
  process.exit(2);
};
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(`--${name}`);
  if (at < 0) return null;
  const [, value] = args.splice(at, 2);
  if (!value || value.startsWith("--")) stop(`--${name} needs a value`);
  return value;
};
if (args.includes("--list")) {
  Object.entries(TARGETS).forEach(([name, t]) => console.log(`${name}${t.usual ? "  (usual)" : ""}`));
  console.log(`Journeys: ${JOURNEYS.map((j) => j.name).join(", ")}`);
  process.exit(0);
}
const environment = option("environment") || "stand-in";
const baseUrl = option("base-url");
const people = option("people");
const names = option("journeys")?.split(",");
const given = option("dist");
const givenSigns = option("dist-signs");
const OUT = path.resolve(option("out") || path.join(HERE, ".output"));
const wrong = args.filter((a) => a.startsWith("--"));
if (wrong.length) stop(`Unknown option: ${wrong.join(", ")}`);
if (!["stand-in", "staging"].includes(environment)) stop(`Unknown environment: ${environment}. One of stand-in, staging.`);
if (environment === "stand-in" && (baseUrl || people)) stop("--base-url and --people belong to --environment staging");
if (environment === "staging") {
  if (!baseUrl) stop("--environment staging needs --base-url");
  try {
    checkBaseUrl(baseUrl);
  } catch (ex) {
    stop(ex.message);
  }
}
const wanted = args.length ? args : Object.keys(TARGETS).filter((name) => TARGETS[name].usual);
const unknown = [...wanted.filter((name) => !TARGETS[name]), ...(names || []).filter((name) => !JOURNEYS.some((j) => j.name === name))];
if (unknown.length) stop(`Unknown: ${unknown.join(", ")}. Targets: ${Object.keys(TARGETS).join(", ")}. Journeys: ${JOURNEYS.map((j) => j.name).join(", ")}.`);
const journeys = names ? JOURNEYS.filter((j) => names.includes(j.name)) : JOURNEYS;

const unproven = (build_sha256) => ({ ...sourceState(ROOT), commit: null, dirty: true, build_sha256 });

// Home waits for the classic service. The builds made here ask for it at this address, where a
// stand-in of it answers (the same as for the other journeys, e2e/layout/mock-server.mjs).
const CLASSIC_PORT = Number(process.env.E2E_MOCK_PORT || 8798);

// The app as it is, and the same with two files exchanged for journeys that sign (their `build`).
const BUILDS = {
  app: { given, dir: "dist", more: [], extra: {} },
  signs: {
    given: givenSigns, dir: "dist-signs", more: ["--config", path.join(ROOT, "e2e", "journeys", "signs.vite.config.mjs")],
    extra: { exchanged_for_stand_ins: ["src/features/landmarks/engine.js", "src/features/signInput/fingerspell/onnxModel.js"] },
  },
};

/** The build, and what it was made from. A build that cannot prove that counts as changed. */
function build(kind = "app") {
  const { given: ready, dir, more, extra } = BUILDS[kind];
  const dist = ready ? path.resolve(ready) : path.join(OUT, dir);
  const note = `${dist}.json`;
  if (ready) {
    const build_sha256 = hashBuild(dist);
    const from = fs.existsSync(note) ? JSON.parse(fs.readFileSync(note, "utf8")) : null;
    if (from?.build_sha256 === build_sha256) return { dist, app: from };
    console.log(`${dist} has no matching ${path.basename(note)}: its record is marked "dirty"`);
    return { dist, app: { ...unproven(build_sha256), ...extra } };
  }
  console.log(kind === "app" ? "building the app..." : "building the app with stand-ins for the hand tracker and the sign model...");
  const source = sourceState(ROOT);
  const made = spawnSync(process.execPath, [path.join(ROOT, "node_modules", "vite", "bin", "vite.js"), "build", ...more, "--outDir", dist, "--emptyOutDir", "--logLevel", "error"], { cwd: ROOT, stdio: "inherit", env: { ...process.env, VITE_WS_SERVER_URL: `ws://localhost:${CLASSIC_PORT}` } });
  if (made.status !== 0) throw new Error("the build failed");
  // Changed while it was being built: it is not that commit either.
  const app = { ...source, dirty: source.dirty || sourceState(ROOT).dirty, build_sha256: hashBuild(dist), ...extra };
  fs.writeFileSync(note, `${JSON.stringify(app, null, 1)}\n`);
  return { dist, app };
}

/** The staging, and which build it serves, as far as that can be shown. */
async function atStaging() {
  // Without the accounts nothing can be done there; the records say so.
  if (!people) return { place: { environment, api: { commit: null }, isolation: null }, app: unproven(null), cannot: "staging needs --people <file>: no made-up accounts were given" };
  const place = await staging({ baseUrl, people });
  if (!given) {
    console.log("no --dist: the record cannot say which build the staging serves");
    return { place, app: unproven(null) };
  }
  const { dist, app } = build();
  // The page names every script by the hash of its content, so the same page is the same build.
  const served = await (await fetch(new URL("/index.html", baseUrl))).text();
  if (served !== fs.readFileSync(path.join(dist, "index.html"), "utf8")) stop(`the staging serves another build than ${dist}`);
  return { place, app };
}

fs.mkdirSync(OUT, { recursive: true });
const sites = {};
let classic = null;
if (environment === "staging") {
  const site = await atStaging();
  Object.keys(BUILDS).forEach((kind) => { sites[kind] = site; });
} else {
  for (const kind of new Set(journeys.map((j) => j.build))) {
    const { dist, app } = build(kind);
    sites[kind] = { place: standIn({ dist }), app };
  }
  classic = spawn(process.execPath, [path.join(ROOT, "e2e", "layout", "mock-server.mjs"), String(CLASSIC_PORT)], { cwd: ROOT, stdio: "ignore" });
}
let fine = true;
for (const name of wanted) {
  const settings = { theme: TARGETS[name].theme || "light", textSize: TARGETS[name].textSize || null };
  for (const journey of journeys) {
    const site = sites[journey.build];
    const known = journey.checks({ environment, keyboard: hasKeyboard(name) });
    const record = await startRecord({ out: OUT, name, app: site.app, flags: journey.flags, known, place: site.place, otherHeavyJobs: process.env.OTHER_HEAVY_JOBS || null });
    let target;
    let reason = site.cannot;
    try {
      // Nothing to do here: no browser is opened for it.
      if (!reason && known.some((k) => !k.cannot)) {
        target = await openTarget(name);
        if (classic) await target.reach(CLASSIC_PORT);
        await journey.run({ target, place: site.place, record, out: OUT, settings });
      }
    } catch (ex) {
      reason = ex instanceof NotHere ? ex.message : `could not start: ${ex.message.split("\n")[0]}`;
    } finally {
      await target?.close().catch(() => {});
    }
    fine = record.finish(reason) && fine;
  }
}
classic?.kill();
console.log(`Records and pictures: ${OUT}`);
process.exit(fine ? 0 : 1);
