/* eslint-env node */
// Layout check: starts the layout mock server and the Vite dev server, runs checks.mjs in Google
// Chrome, then stops both servers.
//
//   npm run test:e2e:layout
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
  const entry = await fetch(`${WEB}/src/main.jsx`, { signal: AbortSignal.timeout(900000) }).then((r) => r.text());
  const dep = (entry.match(/["'](\/node_modules\/\.vite\/deps\/[^"']+)["']/) || [])[1];
  if (dep) await fetch(`${WEB}${dep}`, { signal: AbortSignal.timeout(900000) });
  console.log(`${Math.round((Date.now() - t0) / 1000)} s\n`);

  const checks = spawn(process.execPath, [path.join(HERE, "checks.mjs"), WEB, OUTPUT], { cwd: ROOT, stdio: "inherit" });
  code = await new Promise((resolve) => checks.on("exit", (c) => resolve(c ?? 1)));
  console.log(`\nScreenshots and results.json: ${OUTPUT}`);
} catch (ex) {
  console.error(ex.message);
} finally {
  stopAll();
}
process.exit(code);
