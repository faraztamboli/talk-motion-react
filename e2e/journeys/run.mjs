/* eslint-env node */
// Browser journeys (Deaf-first WP6; journeys in server/docs/deaf-first/USER_JOURNEY_TESTS.md of
// alpharithmic/talkmotion). Builds the app, serves the build with a simulated server and runs, at
// the same time:
//   A      a returning person starts a conversation with one press
//   B      type words and show them large (flag show_text on): the page and inside a conversation
//   C      a guest joins a group by the link in the QR code (flag group_conversation on): people
//          with numbers, raise hand, a dropped connection, the host removes someone
//   E      a sign that was not recognised (flag sign_screen on): it keeps its place, is signed
//          again, guessed or left out; with a build of its own, in which the hand tracker and the
//          sign model are stand-ins (signs.vite.config.mjs)
//   F      understand a document (flag document_check on): the notice that names who it is sent
//          to, a real PDF drawn by pdf.js, pages read one by one, the explanation beside the
//          original with "Check the original" marks; the flag off
//   N      history and privacy (flag history_privacy on): search, titles, notes, bookmarks, deleting
//          one or several; the privacy page; a conversation that is not kept; the flag off
//   K      "make captions bigger" in the search opens the setting, and it is kept
//   L      keyboard only, text at 200%, high contrast
//   M      without a connection (flag offline_mode on): the reply kept through a reload, Speak by
//          the device's own voice while the connection is cut, and the app opened with no
//          connection at all (its own web server, stopped and started by the journey); words
//          spoken into a connection that is gone while it looks open, with the flag and without;
//          a release met half way, and a site that has gone back to the version before
//   P      quick requests and the phrase board (flag phrase_board on): the page, a conversation, My phrases
//   Q      the Communication Pass (flag communication_pass on): write it, show it large, copy, picture, QR
//   S      presets for situations (flag situation_presets on): the choice on the start page, a
//          health-care conversation (nothing spoken by itself), a restaurant one, the flag off
//   W      the conversation workspace (flag workspace on): modes, the kept reply, caption room
//   sweep  the main pages from 320 to 1440 px
//
//   npm run test:e2e:journeys
//   node e2e/journeys/run.mjs A K            (only these)
//   node e2e/journeys/run.mjs --dist <dir>   (use a finished build; it must have been built with
//                                             VITE_WS_SERVER_URL=ws://localhost:8798)
//
// Needs Google Chrome (or CHROME_PATH). Results and screenshots: e2e/journeys/.output/.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const OUTPUT = path.join(HERE, ".output");
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT || 8798);
const FILES = {
  A: "journey-a.mjs",
  B: "journey-b.mjs",
  C: "journey-c.mjs",
  E: "journey-e.mjs",
  F: "journey-f.mjs",
  N: "journey-n.mjs",
  K: "journey-k.mjs",
  L: "journey-l.mjs",
  M: "journey-m.mjs",
  P: "journey-p.mjs",
  Q: "journey-q.mjs",
  S: "journey-s.mjs",
  W: "journey-w.mjs",
  sweep: "sweep.mjs",
};

const args = process.argv.slice(2);
const folder = (option) => {
  const at = args.indexOf(option);
  return at >= 0 ? path.resolve(args.splice(at, 2)[1]) : null;
};
const given = folder("--dist");
const givenSigns = folder("--dist-signs"); // a finished build of signs.vite.config.mjs, for E
const wanted = args.length ? args : Object.keys(FILES);
const unknown = wanted.filter((w) => !FILES[w]);
if (unknown.length) {
  console.error(`Unknown journey: ${unknown.join(", ")}. Choose from ${Object.keys(FILES).join(", ")}.`);
  process.exit(2);
}
const dist = given || path.join(OUTPUT, "dist");
const distSigns = givenSigns || path.join(OUTPUT, "dist-signs");
const OWN_BUILD = new Set(["E"]); // journeys that need the build with stand-ins, not the app's own

fs.rmSync(OUTPUT, { recursive: true, force: true });
fs.mkdirSync(OUTPUT, { recursive: true });

const run = (file, params = [], options = {}) => new Promise((resolve) => {
  const child = spawn(process.execPath, [file, ...params], { cwd: ROOT, stdio: "inherit", ...options });
  child.on("exit", (code) => resolve(code ?? 1));
});

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".wasm": "application/wasm", ".woff2": "font/woff2" };

/** The build, with index.html for every address it has no file for, like the production web server. */
function serveBuild(dir) {
  const server = http.createServer((req, res) => {
    const file = path.normalize(path.join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname)));
    const found = file.startsWith(dir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();
    const send = found ? file : path.join(dir, "index.html");
    res.writeHead(200, { "Content-Type": TYPES[path.extname(send)] || "application/octet-stream" });
    fs.createReadStream(send).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

let code = 1;
let mock;
const sites = [];
const build = async (dir, more = []) => {
  const built = await run(path.join(ROOT, "node_modules", "vite", "bin", "vite.js"), ["build", ...more, "--outDir", dir, "--emptyOutDir", "--logLevel", "error"], {
    env: { ...process.env, VITE_WS_SERVER_URL: `ws://localhost:${MOCK_PORT}` },
  });
  if (built) throw new Error("the build failed");
};
/** Builds (unless a finished build was given), serves, and gives the address. */
const site = async (dir, finished, more) => {
  if (!finished) await build(dir, more);
  if (!fs.existsSync(path.join(dir, "index.html"))) throw new Error(`no build in ${dir}`);
  const web = await serveBuild(dir);
  sites.push(web);
  return `http://127.0.0.1:${web.address().port}`;
};
try {
  let url = null;
  let urlSigns = null;
  if (wanted.some((w) => !OWN_BUILD.has(w))) {
    if (!given) console.log("building the app...");
    url = await site(dist, given);
  }
  if (wanted.some((w) => OWN_BUILD.has(w))) {
    if (!givenSigns) console.log("building the app with stand-ins for the hand tracker and the sign model...");
    urlSigns = await site(distSigns, givenSigns, ["--config", path.join(HERE, "signs.vite.config.mjs")]);
  }
  mock = spawn(process.execPath, [path.join(ROOT, "e2e", "layout", "mock-server.mjs"), String(MOCK_PORT)], { cwd: ROOT, stdio: "ignore" });
  const t0 = Date.now();
  const codes = await Promise.all(wanted.map((w) => run(path.join(HERE, FILES[w]), OWN_BUILD.has(w) ? [urlSigns, OUTPUT, distSigns] : [url, OUTPUT, dist])));
  code = codes.some(Boolean) ? 1 : 0;
  console.log(`\n${wanted.map((w, i) => `${w}: ${codes[i] ? "FAILED" : "passed"}`).join("   ")}   (${Math.round((Date.now() - t0) / 1000)} s)`);
  console.log(`Results and screenshots: ${OUTPUT}`);
} catch (ex) {
  console.error(ex.message);
} finally {
  mock?.kill();
  sites.forEach((web) => web.close());
}
process.exit(code);
