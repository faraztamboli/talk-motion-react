/* eslint-env node */
// The simulated server of the browser journeys as an ordinary web server: the build, the API
// (/api/v1) and the conversation socket on one address. Test code only; it is never part of the
// app and knows nothing about real accounts.
//
// Why: lib.mjs answers the page from inside the automation (context.route, routeWebSocket,
// addInitScript). That works only where Playwright holds the browser. Safari on an iPhone, a
// simulator or a phone at the end of a cable can open an address, and that is all this needs.
//
//   const server = makeServer({ preferences: returningPerson() });      // the same as in lib.mjs
//   const site = await serveStandIn({ dist, server, seed: { theme: "dark" } });
//   ... open site.url in any browser, talk to `server` as before (server.say, server.drop, ...)
//   await site.close();
//
// One address is one signed-in person on one device. For two people, start two.
//
// The device's starting state (session, theme, flags, a silent speech recogniser) is what
// openPerson() puts in; here it is put in by the page itself, as the first script of index.html.
//
// Nothing outside is reached: the page's policy allows this address only. A request to another
// site is refused by the browser and listed in site.refused where the browser reports it.
//
// Which address: a browser gives the microphone, the clipboard and the offline worker only to
// https or to localhost. On this computer, in the iOS simulator, and on an Android phone or
// emulator with `adb reverse tcp:<port> tcp:<port>`, the address is localhost. A phone on the
// network needs https with a certificate it trusts: pass `tls` and `host`.
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { createRequire } from "node:module";
import { FLAGS, seedDevice, seedValues } from "./lib.mjs";

const require = createRequire(import.meta.url);
const { WebSocketServer } = require("ws");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".wasm": "application/wasm", ".woff2": "font/woff2", ".gz": "application/gzip", ".mp4": "video/mp4", ".webm": "video/webm",
};
const REFUSED = "/__standin/refused";

/** Text that is safe inside a <script>: no value can end it or start a comment. */
const inScript = (value) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** index.html with the starting state put in before any script of the app runs. */
export function withSeed(html, values) {
  const script = `<script>(${seedDevice.toString()})(${inScript(values)});</script>`;
  const at = html.search(/<head[^>]*>/i);
  if (at < 0) throw new Error("index.html has no <head>");
  const after = at + html.slice(at).indexOf(">") + 1;
  return html.slice(0, after) + script + html.slice(after);
}

/** The request and the answer in the shape makeServer().handle() works with (Playwright's route). */
function asRoute(req, body, res, origin) {
  return {
    request: () => ({
      url: () => origin + req.url,
      method: () => req.method,
      headers: () => req.headers,
      postDataBuffer: () => (body.length ? body : null),
      postDataJSON: () => (body.length ? JSON.parse(body.toString("utf8")) : null),
    }),
    fulfill: ({ status = 200, contentType, body: answer = "" }) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, { "Cache-Control": "no-store", ...(contentType ? { "Content-Type": contentType } : {}) });
      res.end(status === 204 ? undefined : answer);
    },
    // No answer at all, as when the connection is gone.
    abort: () => { req.socket.destroy(); },
  };
}

/** The connection in the shape makeServer().onSocket() works with (Playwright's WebSocketRoute). */
function asSocket(ws) {
  return {
    send: (text) => { if (ws.readyState === ws.OPEN) ws.send(text); },
    close: ({ code, reason } = {}) => ws.close(code, reason),
    onMessage: (heard) => ws.on("message", (data) => heard(data.toString("utf8"))),
  };
}

const readBody = (req) => new Promise((resolve, reject) => {
  const parts = [];
  req.on("data", (part) => parts.push(part));
  req.on("end", () => resolve(Buffer.concat(parts)));
  req.on("error", reject);
});

/**
 * @param {object} o
 * @param {string} o.dist      a finished build
 * @param {object} o.server    makeServer(...) of lib.mjs
 * @param {object} [o.seed]    theme, lastSetup, storage, account, ownFlags, voice: as openPerson()
 * @param {string} [o.host]    the address to listen on; only this computer unless said otherwise
 * @param {string} [o.name]    the name in the address (default: localhost, which every browser trusts)
 * @param {number} [o.port]    0: any free one
 * @param {{key: Buffer, cert: Buffer}} [o.tls]  for a device that is not on this computer
 */
export async function serveStandIn({ dist, server, seed = {}, host = "127.0.0.1", name = "localhost", port = 0, tls = null }) {
  const root = path.resolve(dist);
  const index = path.join(root, "index.html");
  if (!fs.existsSync(index)) throw new Error(`no build in ${root}`);
  const values = seedValues({ ...seed, flags: server.flags || FLAGS });
  const refused = [];
  const failures = [];
  let origin = "";

  const answer = async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (pathname === REFUSED) {
      const report = JSON.parse((await readBody(req)).toString("utf8") || "{}")["csp-report"] || {};
      refused.push(report["blocked-uri"] || "unknown");
      res.writeHead(204).end();
      return;
    }
    if (pathname.startsWith("/api/v1/")) {
      await server.handle(asRoute(req, await readBody(req), res, origin));
      return;
    }
    const file = path.normalize(path.join(root, pathname));
    const found = file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile() && file !== index;
    if (found) {
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
      return;
    }
    // index.html for every address there is no file for, with 200, like the production web server
    res.writeHead(200, {
      "Content-Type": TYPES[".html"],
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'self' data: blob: ws://localhost:* ${origin.replace(/^http/, "ws")}; report-uri ${REFUSED}`,
    });
    res.end(withSeed(fs.readFileSync(index, "utf8"), values));
  };
  const onRequest = (req, res) => {
    answer(req, res).catch((ex) => {
      failures.push(`${req.method} ${req.url}: ${ex.message}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  };
  const web = tls ? https.createServer(tls, onRequest) : http.createServer(onRequest);
  const sockets = new WebSocketServer({ noServer: true });
  web.on("upgrade", (req, socket, head) => {
    if (!new URL(req.url, "http://x").pathname.startsWith("/ws/conversations/")) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => server.onSocket(asSocket(ws)));
  });
  await new Promise((resolve, reject) => {
    web.once("error", reject);
    web.listen(port, host, resolve);
  });
  origin = `${tls ? "https" : "http"}://${name}:${web.address().port}`;
  return {
    url: origin,
    port: web.address().port,
    refused, // addresses outside that the page asked for and the browser refused
    failures, // answers the stand-in could not give: a mistake in the test, never the app's
    close: () => new Promise((resolve) => {
      sockets.clients.forEach((ws) => ws.terminate());
      web.close(resolve);
      web.closeAllConnections?.();
    }),
  };
}
