/**
 * The page's side of the service worker (Deaf-first WP15, flag offline_mode; the worker itself is
 * public/sw.js, where its rules are written down).
 *
 * startOfflineShell   registers the worker and hands it the build's list of files to keep
 *                     (offline-files.json). Called on every visit with the flag, so the kept
 *                     files follow each new version, and again when a try did not work
 *                     (useOfflineShell.js).
 * stopOfflineShell    unregisters it and deletes what it kept. Called when the server says the
 *                     flag is off for this person, when nobody is signed in, and when the site
 *                     has no list any more (it has gone back to a version without offline mode).
 *
 * Neither ever throws, and neither is needed for anything else to work: without the worker the
 * app is what it was.
 */
export const SW_URL = "/sw.js";
export const FILES_URL = "/offline-files.json";
export const CACHE_PREFIX = "tm-offline-";
/** Set on <html> when the files are kept: "ready", or the reason they are not. Read by the checks. */
export const STATE_ATTRIBUTE = "data-tm-offline-shell";

const ASK_TIMEOUT_MS = 60000;

function workers(nav = globalThis.navigator) {
  try {
    return nav?.serviceWorker || null;
  } catch {
    return null;
  }
}

export function validList(list) {
  const path = (value) => typeof value === "string" && value.startsWith("/assets/") && !value.includes("..");
  return Boolean(
    list &&
      list.version === 2 &&
      Array.isArray(list.files) &&
      Array.isArray(list.entry) &&
      list.files.length > 0 &&
      list.entry.length > 0 &&
      list.files.every(path) &&
      list.entry.every((e) => list.files.includes(e)) &&
      list.files.every((f) => /^[0-9a-f]{64}$/.test(list.sha256?.[f] || ""))
  );
}

function mark(state, doc = globalThis.document) {
  try {
    doc?.documentElement?.setAttribute(STATE_ATTRIBUTE, state);
  } catch {
    // no document: nothing to mark
  }
}

/** Ask the worker something and wait for its answer. */
function ask(worker, message, Channel = globalThis.MessageChannel) {
  return new Promise((resolve) => {
    const channel = new Channel();
    const timer = setTimeout(() => resolve({ ok: false, reason: "no-answer" }), ASK_TIMEOUT_MS);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data || { ok: false, reason: "no-answer" });
    };
    worker.postMessage(message, [channel.port2]);
  });
}

export async function startOfflineShell({
  nav = globalThis.navigator,
  fetchFn = globalThis.fetch,
  doc = globalThis.document,
  cacheStore = globalThis.caches,
  Channel,
} = {}) {
  const sw = workers(nav);
  if (!sw) return { ok: false, reason: "unsupported" };
  try {
    const response = await fetchFn(FILES_URL, { cache: "no-store" });
    if (!response.ok) throw new Error("no answer about the list");
    // For a file it does not have, the web server answers with the app's page.
    if ((response.headers.get("content-type") || "").toLowerCase().includes("text/html")) {
      await stopOfflineShell({ nav, cacheStore, doc });
      mark("not-offered", doc);
      return { ok: false, reason: "not-offered" };
    }
    const list = await response.json();
    if (!validList(list)) {
      mark("bad-list", doc);
      return { ok: false, reason: "bad-list" };
    }
    await sw.register(SW_URL, { scope: "/", updateViaCache: "none" });
    const registration = await sw.ready;
    const message = { type: "tm-offline-files", files: list.files, entry: list.entry, sha256: list.sha256 };
    const result = await ask(registration.active, message, Channel);
    mark(result.ok ? "ready" : result.reason || "failed", doc);
    return result;
  } catch {
    // No connection (the list cannot be fetched: what was kept before stays), or a browser that
    // refuses workers here.
    mark("not-updated", doc);
    return { ok: false, reason: "not-updated" };
  }
}

export async function stopOfflineShell({ nav = globalThis.navigator, cacheStore = globalThis.caches, doc = globalThis.document } = {}) {
  let removed = 0;
  try {
    const sw = workers(nav);
    const registrations = sw?.getRegistrations ? await sw.getRegistrations() : [];
    for (const registration of registrations) {
      const worker = registration.active || registration.waiting || registration.installing;
      // Only TalkMotion's own worker, by its file.
      if (worker && new URL(worker.scriptURL).pathname === SW_URL) {
        await registration.unregister();
        removed += 1;
      }
    }
    const names = cacheStore?.keys ? await cacheStore.keys() : [];
    for (const name of names) {
      if (name.startsWith(CACHE_PREFIX)) await cacheStore.delete(name);
    }
    doc?.documentElement?.removeAttribute(STATE_ATTRIBUTE);
  } catch {
    // Storage refused: there is nothing more this page can do about it.
  }
  return removed;
}
