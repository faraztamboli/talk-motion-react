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
 *   - Program files have a name made from their content, so a kept one is always the right one:
 *     kept first, the network otherwise. Files that are not on the list are never kept.
 *   - Everything else (the API, websockets, videos, other sites) is not touched: no code here
 *     runs for it.
 *
 * This file is plain JavaScript on purpose: it is served as it is, never bundled.
 */
"use strict";

const CACHE = "tm-offline-v1";
const CACHE_PREFIX = "tm-offline-";
const SHELL = "/index.html";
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

/**
 * Keep exactly these files and the page that goes with them. Everything is fetched before
 * anything is replaced, and the page is replaced only if it names every start file on the list:
 * a page from a newer or older build than the list is left for the next visit to sort out.
 */
async function keep(files, entry) {
  if (!Array.isArray(files) || !Array.isArray(entry) || !files.length || files.length > MAX_FILES) return { ok: false, reason: "bad-list" };
  if (!files.every(listedPath) || !entry.length || !entry.every((e) => files.includes(e))) return { ok: false, reason: "bad-list" };
  const cache = await caches.open(CACHE);
  const page = await fetch(SHELL, { cache: "no-store" });
  if (!page.ok) return { ok: false, reason: "no-page" };
  const html = await page.clone().text();
  if (!entry.every((e) => html.includes(e))) return { ok: false, reason: "page-and-list-differ" };

  const have = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
  const missing = files.filter((f) => !have.has(f));
  const fetched = await Promise.all(
    missing.map(async (f) => {
      const response = await fetch(f, { cache: "no-cache" });
      if (!response.ok) throw new Error("not kept: " + f);
      return [f, response];
    })
  );
  for (const [f, response] of fetched) await cache.put(f, response);
  await cache.put(SHELL, page);
  const want = new Set(files);
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (path !== SHELL && !want.has(path)) await cache.delete(request);
  }
  return { ok: true, files: files.length };
}

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "tm-offline-files") return;
  const reply = (result) => event.ports && event.ports[0] && event.ports[0].postMessage(result);
  event.waitUntil(
    keep(data.files, data.entry).then(reply, () => reply({ ok: false, reason: "failed" }))
  );
});

/** The page from the network; the kept one when the network fails or keeps us waiting. */
async function page(request) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(SHELL);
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
  const cache = await caches.open(CACHE);
  return (await cache.match(request, { ignoreVary: true })) || fetch(request);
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
    return;
  }
  if (url.pathname.startsWith(ASSETS) && !url.search) event.respondWith(programFile(request));
});
