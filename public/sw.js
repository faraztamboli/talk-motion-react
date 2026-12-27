/*
 * TalkMotion's service worker (Deaf-first WP15, flag offline_mode).
 *
 * One job: Show text, the phrase board and the Communication Pass open when the device cannot
 * reach TalkMotion. For that it keeps, on the device:
 *   - the app's page (/index.html), and
 *   - the app's own program files the page names (under /assets/, listed in /offline-files.json
 *     by the build: the app's start and those three pages).
 * Nothing a person wrote, said or received is kept here, and nothing from /api or any other site.
 *
 * Rules:
 *   - It is registered by the page only for a person who has the flag, and unregistered (and the
 *     files deleted) when the server says the flag is off, or nobody is signed in.
 *   - A page is always asked from the network first. The kept page is used only when the network
 *     fails, has not answered within PAGE_WAIT_MS, or answers that the server is down (5xx), so a
 *     new version is never held back by an old kept one.
 *   - A program file is kept only when it is, byte for byte, the file the build made (its SHA-256
 *     is on the list) and is sent as what it is. The web server answers "200" with the app's page
 *     for a file it does not have, which happens in the middle of a release: that answer must
 *     never be kept under a program file's name (REVIEW-R68, R68-W2).
 *   - What is kept is checked again each time a list arrives; a wrong or missing file is fetched
 *     again. A wrong one found when a page asks for it is thrown away and the network is asked.
 *   - Files that are not on the list are never kept.
 *   - It removes itself, with what it kept, when the site no longer has the list: the site has
 *     gone back to a version without offline mode, which cannot remove it (R68-W3).
 *   - Everything else (the API, websockets, videos, other sites) is not touched: no code here
 *     runs for it.
 *
 * This file is plain JavaScript on purpose: it is served as it is, never bundled.
 */
"use strict";

const CACHE = "tm-offline-v1";
const CACHE_PREFIX = "tm-offline-";
const SHELL = "/index.html";
const LIST = "/offline-files.json";
const ASSETS = "/assets/";
const PAGE_WAIT_MS = 5000;
const MAX_FILES = 300;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  );
});

/** Only the app's own program files, by path: nothing with a query, nothing outside /assets/. */
function listedPath(value) {
  return typeof value === "string" && value.startsWith(ASSETS) && !value.includes("..") && !value.includes("?") && !value.includes("#") && !value.includes("//");
}

/** Is it sent as what its name says? A browser refuses a program file sent as a page. */
function rightType(path, response) {
  const type = (response.headers.get("content-type") || "").toLowerCase();
  if (/\.m?js$/.test(path)) return type.includes("javascript");
  if (path.endsWith(".css")) return type.includes("text/css");
  return !type.includes("text/html");
}

async function rightFile(path, response, sha256) {
  if (!response || !response.ok || !rightType(path, response)) return false;
  const digest = await crypto.subtle.digest("SHA-256", await response.clone().arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("") === sha256;
}

/**
 * Keep exactly these files and the page that goes with them. Each right file is kept as it
 * arrives, so a try that is cut off is carried on by the next one. The page is replaced only when
 * every file is there, and only by a page that names every start file on the list (a page from a
 * newer or older build is left for the next try to sort out); what it no longer needs goes last.
 */
async function keep(files, entry, sha256) {
  if (!Array.isArray(files) || !Array.isArray(entry) || !files.length || files.length > MAX_FILES) return { ok: false, reason: "bad-list" };
  if (!files.every(listedPath) || !entry.length || !entry.every((e) => files.includes(e))) return { ok: false, reason: "bad-list" };
  if (!sha256 || !files.every((f) => /^[0-9a-f]{64}$/.test(sha256[f] || ""))) return { ok: false, reason: "bad-list" };
  const cache = await caches.open(CACHE);
  const page = await fetch(SHELL, { cache: "no-store" });
  if (!page.ok) return { ok: false, reason: "no-page" };
  const html = await page.clone().text();
  if (!entry.every((e) => html.includes(e))) return { ok: false, reason: "page-and-list-differ" };

  const there = await Promise.allSettled(
    files.map(async (f) => {
      const kept = await cache.match(f);
      if (await rightFile(f, kept, sha256[f])) return;
      if (kept) await cache.delete(f);
      const response = await fetch(f, { cache: "no-cache" });
      if (!(await rightFile(f, response, sha256[f]))) throw new Error("not the file on the list: " + f);
      await cache.put(f, response);
    })
  );
  if (there.some((one) => one.status === "rejected")) return { ok: false, reason: "files-missing" };
  await cache.put(SHELL, page);
  const want = new Set(files);
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (path !== SHELL && !want.has(path)) await cache.delete(request);
  }
  return { ok: true, files: files.length };
}

// One list at a time: two tabs with the lists of two builds must not remove each other's files.
let turn = Promise.resolve();

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "tm-offline-files") return;
  const reply = (result) => event.ports && event.ports[0] && event.ports[0].postMessage(result);
  turn = turn.then(() => keep(data.files, data.entry, data.sha256)).then(reply, () => reply({ ok: false, reason: "failed" }));
  event.waitUntil(turn);
});

/**
 * Does the site still have offline mode? Asked with every page. Only a site that is up and has no
 * list counts as "no": it sends the app's page in place of the list, or "not found" while it does
 * have the app's page (a gateway with no server behind it says "not found" to everything).
 */
async function notOffered() {
  const isPage = (answer) => answer.ok && (answer.headers.get("content-type") || "").toLowerCase().includes("text/html");
  const answer = await fetch(LIST, { cache: "no-store" });
  if (isPage(answer)) return true;
  return answer.status === 404 && isPage(await fetch(SHELL, { cache: "no-store" }));
}

async function leaveWhenNotOffered() {
  try {
    if (!(await notOffered())) return;
  } catch (err) {
    return; // no connection: that says nothing about the site
  }
  const names = await caches.keys();
  await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX)).map((n) => caches.delete(n)));
  await self.registration.unregister();
}

/** What is kept, or null. Looking must not make an empty store: this worker still answers for the
 *  open page after it, or the page, has taken everything away. */
const store = async () => ((await caches.has(CACHE)) ? caches.open(CACHE) : null);

/** The page from the network; the kept one when the network fails or keeps us waiting. */
async function page(request) {
  const cache = await store();
  const kept = cache && (await cache.match(SHELL));
  if (!kept) return fetch(request);
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), PAGE_WAIT_MS);
  });
  try {
    const answer = await Promise.race([fetch(request), late]);
    // No answer in time, or the answer of a gateway whose server is down (502, 503, 504).
    if (!answer || answer.status >= 500) return kept;
    return answer;
  } catch (err) {
    return kept;
  } finally {
    clearTimeout(timer);
  }
}

async function programFile(request) {
  const cache = await store();
  const kept = cache && (await cache.match(request, { ignoreVary: true }));
  if (kept) {
    if (rightType(new URL(request.url).pathname, kept)) return kept;
    await cache.delete(request);
  }
  return fetch(request);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // A file opened in the tab (a picture, a video) is not the app's page.
    if (url.pathname.startsWith("/api/") || /\.[a-z0-9]{2,5}$/i.test(url.pathname)) return;
    event.respondWith(page(request));
    event.waitUntil(leaveWhenNotOffered());
    return;
  }
  if (url.pathname.startsWith(ASSETS) && !url.search) event.respondWith(programFile(request));
});
