/* eslint-env node */
// Layout check: starts the layout mock server and the Vite dev server, runs checks.mjs (page
// widths), nav-checks.mjs (sidebar highlight) and phone-checks.mjs (iPhone sizes: tab bar, no
// sideways scrolling, no zoom-on-tap text boxes) in Google Chrome, then stops both servers.
//
//   npm run test:e2e:layout
//   node e2e/layout/run.mjs phone      (only the phone check)
//   node e2e/layout/run.mjs themes     (only the theme check: light, dark, high contrast)
//   node e2e/layout/run.mjs launcher   (only the launcher check)
//   node e2e/layout/run.mjs destinations (only the five-destinations check)
//   node e2e/layout/run.mjs accessibility (only the Accessibility settings check, WP3)
//   node e2e/layout/run.mjs captions   (only the small-phone caption readability check)
//
// Needs Google Chrome (or CHROME_PATH). Screenshots and results.json go to e2e/layout/.output/.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT || 8797);
const WEB_PORT = Number(process.env.E2E_WEB_PORT || 5197);
const OUTPUT = path.join(HERE, ".output");
// 127.0.0.1, not localhost: Node's fetch may resolve localhost to ::1 while Vite listens on IPv4.
const WEB = `http://127.0.0.1:${WEB_PORT}`;

fs.rmSync(OUTPUT, { recursive: true, force: true });
fs.mkdirSync(OUTPUT, { recursive: true });

const children = [];
function start(name, args, env = {}) {
  const log = fs.createWriteStream(path.join(OUTPUT, `${name}.log`));
  const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.on("exit", (code) => { child.exited = true; if (code) console.error(`${name} exited with code ${code} (see ${name}.log)`); });
  children.push(child);
  return child;
}
const stopAll = () => children.forEach((c) => !c.exited && c.kill());
process.on("SIGINT", () => { stopAll(); process.exit(130); });

async function waitForHttp(url, timeoutMs, child) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (child.exited) return false;
    try {
      if ((await fetch(url)).ok) return true;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

let code = 1;
try {
  const mock = start("mock-server", [path.join(HERE, "mock-server.mjs"), String(MOCK_PORT)]);
  if (!(await waitForHttp(`http://localhost:${MOCK_PORT}/`, 15000, mock))) throw new Error(`mock server didn't start on port ${MOCK_PORT}`);

  const vite = start("vite", [path.join(ROOT, "node_modules", "vite", "bin", "vite.js"), "--port", String(WEB_PORT), "--strictPort", "--host", "127.0.0.1"],
    { VITE_WS_SERVER_URL: `ws://localhost:${MOCK_PORT}` });
  if (!(await waitForHttp(WEB, 120000, vite))) throw new Error(`Vite didn't start on port ${WEB_PORT} (is the port free?)`);

  // Pre-bundle the dependencies before the browser's page-load timeout starts (see
  // e2e/subtitle-designer/run.mjs).
  const t0 = Date.now();
  process.stdout.write("warming up Vite (pre-bundling dependencies)... ");
  // Node's fetch gives up on a response after 5 minutes whatever the signal says, and a cold
  // dependency scan can take longer, so retry until it is done.
  const fetchText = async (url) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fetch(url).then((r) => r.text());
      } catch (ex) {
        if (attempt >= 4 || vite.exited) throw ex;
      }
    }
  };
  const entry = await fetchText(`${WEB}/src/main.jsx`);
  const dep = (entry.match(/["'](\/node_modules\/\.vite\/deps\/[^"']+)["']/) || [])[1];
  if (dep) await fetchText(`${WEB}${dep}`);
  console.log(`${Math.round((Date.now() - t0) / 1000)} s\n`);

  const runChecks = (file) => new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(HERE, file), WEB, OUTPUT], { cwd: ROOT, stdio: "inherit" });
    child.on("exit", (c) => resolve(c ?? 1));
  });
  // `node run.mjs phone` runs only the phone check.
  if (process.argv[2] === "phone") {
    code = await runChecks("phone-checks.mjs");
  } else if (process.argv[2] === "themes") {
    code = await runChecks("theme-checks.mjs");
  } else if (process.argv[2] === "launcher") {
    code = await runChecks("launcher-checks.mjs");
  } else if (process.argv[2] === "destinations") {
    code = await runChecks("destinations-checks.mjs");
  } else if (process.argv[2] === "accessibility") {
    code = await runChecks("accessibility-checks.mjs");
  } else if (process.argv[2] === "captions") {
    code = await runChecks("caption-checks.mjs");
  } else {
    const layout = await runChecks("checks.mjs");
    console.log("");
    const nav = await runChecks("nav-checks.mjs");
    console.log("");
    const phone = await runChecks("phone-checks.mjs");
    code = layout || nav || phone;
  }
  console.log(`\nScreenshots and results.json: ${OUTPUT}`);
} catch (ex) {
  console.error(ex.message);
} finally {
  stopAll();
}
process.exit(code);
