/**
 * Without a connection, outside a conversation (Deaf-first WP15, flag `offline_mode`).
 *
 * - the build's list of files to keep: the app's start and the three pages, nothing else;
 * - the service worker (public/sw.js), run here against a made-up browser: what it keeps, what it
 *   answers from the device and when, what it never touches, how it recovers from a try that was
 *   cut off or met a release half way, and that it removes itself after a rollback;
 * - the page's side: registering, handing over the list, and taking everything away again;
 * - the account's last-known flags: when they are kept, used and removed;
 * - the notice in words, and the page shown where a page could not be loaded.
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { createHash, webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import { OFFLINE_PAGES, offlineFileList, onlyWritten, withHashes } from "./fileList";
import { CACHE_PREFIX, FILES_URL, STATE_ATTRIBUTE, SW_URL, startOfflineShell, stopOfflineShell, validList } from "./shell";
import { RETRY_MS, keepOfflineShell } from "./useOfflineShell";
import { LAST_FLAGS_KEY, LAST_FLAGS_MAX_AGE_MS, forgetLastFlags, readLastFlags, rememberLastFlags } from "./lastFlags";
import OfflineNotice, { PageNotLoaded, isLoadFailure } from "./OfflineNotice";
import ErrorBoundary from "../../components/ErrorBoundary";
import { ACCOUNT_COPY_KEYS, PERSONAL_DEVICE_KEYS, clearAccountCopies, clearPersonalDeviceData } from "../account/deviceOwner";
import flagsReducer, { clearServerFlags, setLastKnownFlags, setServerFlags } from "../../app/features/flagsSlice";

// --------------------------------------------------------------------------- the build's list

const chunk = (fileName, over = {}) => ({ type: "chunk", fileName, imports: [], dynamicImports: [], facadeModuleId: null, isEntry: false, viteMetadata: { importedCss: new Set(), importedAssets: new Set() }, ...over });
const src = (file) => `C:\\work\\app\\src\\${file.replace(/\//g, "\\")}`;

function build() {
  const items = [
    chunk("assets/index.aaa.js", { isEntry: true, imports: ["assets/vendor.bbb.js"], dynamicImports: ["assets/ShowTextPage.ccc.js", "assets/PhrasesPage.ddd.js", "assets/PassPage.eee.js", "assets/HomePage.fff.js", "assets/ConversationView.ggg.js"], viteMetadata: { importedCss: new Set(["assets/index.aaa.css"]), importedAssets: new Set(["assets/logo.111.png"]) } }),
    chunk("assets/vendor.bbb.js"),
    chunk("assets/ShowTextPage.ccc.js", { facadeModuleId: src("features/showText/ShowTextPage.jsx"), imports: ["assets/index.aaa.js", "assets/ShowText.hhh.js"] }),
    chunk("assets/ShowText.hhh.js", { imports: ["assets/index.aaa.js"], viteMetadata: { importedCss: new Set(["assets/ShowText.hhh.css"]), importedAssets: new Set() } }),
    chunk("assets/PhrasesPage.ddd.js", { facadeModuleId: "/work/app/src/features/speakingForMe/PhrasesPage.jsx", imports: ["assets/index.aaa.js", "assets/speakingForMe.iii.js"] }),
    // a file with nothing but styles: Vite drops it later, its styles stay
    chunk("assets/speakingForMe.iii.js", { viteMetadata: { importedCss: new Set(["assets/speakingForMe.iii.css"]), importedAssets: new Set() } }),
    chunk("assets/PassPage.eee.js", { facadeModuleId: src("features/pass/PassPage.jsx"), imports: ["assets/index.aaa.js"], dynamicImports: ["assets/qr.jjj.js"] }),
    chunk("assets/qr.jjj.js", { imports: ["assets/vendor.bbb.js"] }),
    chunk("assets/HomePage.fff.js", { facadeModuleId: src("features/home/HomePage.jsx"), imports: ["assets/index.aaa.js", "assets/ShowText.hhh.js"] }),
    chunk("assets/ConversationView.ggg.js", { facadeModuleId: src("features/conversation/components/ConversationView.jsx"), imports: ["assets/index.aaa.js"] }),
  ];
  const bundle = Object.fromEntries(items.map((c) => [c.fileName, c]));
  ["assets/index.aaa.css", "assets/logo.111.png", "assets/ShowText.hhh.css", "assets/speakingForMe.iii.css"].forEach((name) => {
    bundle[name] = { type: "asset", fileName: name };
  });
  return bundle;
}

describe("the build's list of files to keep", () => {
  it("is the app's start and the three pages with what each loads, also later, and nothing else", () => {
    expect(OFFLINE_PAGES).toEqual(["features/showText/ShowTextPage.jsx", "features/speakingForMe/PhrasesPage.jsx", "features/pass/PassPage.jsx"]);
    const list = offlineFileList(build());
    expect(list.version).toBe(2);
    expect(list.entry).toEqual(["/assets/index.aaa.js"]);
    expect(list.files).toEqual(
      [
        "/assets/index.aaa.js", "/assets/vendor.bbb.js", "/assets/index.aaa.css", "/assets/logo.111.png",
        "/assets/ShowTextPage.ccc.js", "/assets/ShowText.hhh.js", "/assets/ShowText.hhh.css",
        "/assets/PhrasesPage.ddd.js", "/assets/speakingForMe.iii.js", "/assets/speakingForMe.iii.css",
        "/assets/PassPage.eee.js", "/assets/qr.jjj.js", // what the pass loads later belongs to it
      ].sort()
    );
    // the other pages the app's start can load later are not kept
    expect(list.files).not.toContain("/assets/HomePage.fff.js");
    expect(list.files).not.toContain("/assets/ConversationView.ggg.js");
  });

  it("fails the build when a page is not found, or found twice, or there is no start file", () => {
    const missing = build();
    delete missing["assets/PassPage.eee.js"];
    expect(() => offlineFileList(missing)).toThrow(/0 files for the page features\/pass\/PassPage\.jsx/);
    const twice = build();
    twice["assets/Other.zzz.js"] = chunk("assets/Other.zzz.js", { facadeModuleId: src("old/features/pass/PassPage.jsx") });
    expect(() => offlineFileList(twice)).toThrow(/2 files for the page/);
    const noStart = build();
    noStart["assets/index.aaa.js"].isEntry = false;
    expect(() => offlineFileList(noStart)).toThrow(/no start file/);
  });

  it("names only files that were written; a start file that was not is a broken build", () => {
    const bundle = build();
    const list = offlineFileList(bundle);
    delete bundle["assets/speakingForMe.iii.js"]; // dropped by Vite: only styles
    const written = onlyWritten(list, bundle);
    expect(written.files).not.toContain("/assets/speakingForMe.iii.js");
    expect(written.files).toContain("/assets/speakingForMe.iii.css");
    expect(written.files).toHaveLength(list.files.length - 1);
    delete bundle["assets/index.aaa.js"];
    expect(() => onlyWritten(list, bundle)).toThrow(/start file not written/);
  });

  it("gives each file its fingerprint, so that a wrong file can be told from the right one", () => {
    const list = withHashes({ version: 2, entry: ["/assets/a.js"], files: ["/assets/a.js", "/assets/b.css"] }, (file) => `hash of ${file}`);
    expect(list.sha256).toEqual({ "/assets/a.js": "hash of /assets/a.js", "/assets/b.css": "hash of /assets/b.css" });
    expect(list.files).toHaveLength(2);
  });
});

// --------------------------------------------------------------------------- the service worker

const ORIGIN = "https://app.example";

/** Run public/sw.js in a made-up worker scope. `net` answers fetches by path, or throws. */
function worker(net) {
  const listeners = {};
  const stores = new Map();
  const open = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const data = stores.get(name);
    const key = (request) => new URL(typeof request === "string" ? request : request.url, ORIGIN).pathname;
    return {
      match: async (request) => data.get(key(request)),
      put: async (request, response) => void data.set(key(request), response),
      delete: async (request) => data.delete(key(request)),
      keys: async () => [...data.keys()].map((p) => ({ url: ORIGIN + p })),
      data,
    };
  };
  const asked = [];
  const scope = {
    location: { origin: ORIGIN },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => {}) },
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    registration: { unregister: vi.fn(async () => true) },
  };
  const caches = { has: async (name) => stores.has(name), open: async (name) => open(name), keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name) };
  const fetchFn = async (request, options) => {
    const url = new URL(typeof request === "string" ? request : request.url, ORIGIN);
    asked.push({ path: url.pathname, options });
    return net(url.pathname, url);
  };
  const source = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
  // eslint-disable-next-line no-new-func
  new Function("self", "caches", "fetch", "setTimeout", "clearTimeout", "URL", "Promise", "crypto", source)(
    scope,
    caches,
    fetchFn,
    // whichever clock the test has put in place by the time the worker asks
    (...args) => setTimeout(...args),
    (...args) => clearTimeout(...args),
    URL,
    Promise,
    webcrypto
  );
  const cache = () => open("tm-offline-v1").data;
  const message = async (data) => {
    let reply;
    let done;
    listeners.message({ data, ports: [{ postMessage: (r) => (reply = r) }], waitUntil: (p) => (done = p) });
    await done;
    return reply;
  };
  /** What the worker answers for a request, or undefined when it leaves the request alone. */
  const request = (pathname, { mode = "cors", method = "GET", origin = ORIGIN } = {}) => {
    let answer;
    listeners.fetch({ request: { url: origin + pathname, method, mode }, respondWith: (p) => (answer = p), waitUntil: (p) => (after.last = p) });
    return answer;
  };
  /** What the worker goes on doing after it has answered for a page. */
  const after = { last: null };
  return { after, listeners, stores, cache, message, request, asked, scope, source };
}

const HTML = "text/html; charset=utf-8";
const res = (body, status = 200, type = HTML) => ({
  ok: status >= 200 && status < 300,
  status,
  body,
  headers: { get: (name) => (name.toLowerCase() === "content-type" ? type : null) },
  clone: () => res(body, status, type),
  text: async () => body,
  arrayBuffer: async () => Buffer.from(body),
});
const PAGE = '<html><script type="module" src="/assets/index.aaa.js"></script></html>';
const FILES = ["/assets/index.aaa.js", "/assets/index.aaa.css", "/assets/ShowTextPage.ccc.js"];
const typeOf = (p) => (p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : "image/png");
const file = (p) => res(`file ${p}`, 200, typeOf(p));
const site = (p) => (p === "/index.html" ? res(PAGE) : p === "/offline-files.json" ? res(JSON.stringify({ version: 2, files: FILES }), 200, "application/json") : p.startsWith("/assets/") ? file(p) : res("other"));
const hashes = (files) => Object.fromEntries(files.map((f) => [f, createHash("sha256").update(`file ${f}`).digest("hex")]));
const ask = (files = FILES, entry = ["/assets/index.aaa.js"]) => ({ type: "tm-offline-files", files, entry, sha256: hashes(files) });

describe("the service worker", () => {
  it("keeps exactly the listed files and the page that names the start file", async () => {
    const w = worker(site);
    expect(await w.message(ask())).toEqual({ ok: true, files: 3 });
    expect([...w.cache().keys()].sort()).toEqual(["/index.html", ...FILES].sort());
    expect(w.cache().get("/index.html").body).toBe(PAGE);
    // the page is asked afresh, not from the browser's own store
    expect(w.asked.find((a) => a.path === "/index.html").options).toEqual({ cache: "no-store" });
    // nothing but the page and the listed files was asked for
    expect(w.asked.map((a) => a.path).sort()).toEqual(["/index.html", ...FILES].sort());
  });

  it("a new list replaces the old one: new files are added, files no longer listed are removed", async () => {
    const w = worker(site);
    await w.message(ask());
    const next = ["/assets/index.aaa.js", "/assets/PassPage.eee.js"];
    w.asked.length = 0;
    expect((await w.message(ask(next))).ok).toBe(true);
    expect([...w.cache().keys()].sort()).toEqual(["/index.html", ...next].sort());
    // what was already kept is not fetched again
    expect(w.asked.map((a) => a.path).sort()).toEqual(["/assets/PassPage.eee.js", "/index.html"]);
  });

  it("does not keep a page that names another build's start file, and leaves what it had", async () => {
    const w = worker(site);
    await w.message(ask());
    const before = [...w.cache().keys()].sort();
    const reply = await w.message(ask(["/assets/index.NEW.js"], ["/assets/index.NEW.js"]));
    expect(reply).toEqual({ ok: false, reason: "page-and-list-differ" });
    expect([...w.cache().keys()].sort()).toEqual(before);
  });

  it("never keeps a page without its files: cut off in the middle, the next try fetches only what is missing", async () => {
    let cut = true;
    const w = worker((p) => {
      if (cut && p === "/assets/index.aaa.css") throw new TypeError("Failed to fetch");
      return site(p);
    });
    expect(await w.message(ask())).toEqual({ ok: false, reason: "files-missing" });
    expect(w.cache().has("/index.html")).toBe(false);
    cut = false;
    w.asked.length = 0;
    expect(await w.message(ask())).toEqual({ ok: true, files: 3 });
    expect(w.asked.map((a) => a.path).sort()).toEqual(["/assets/index.aaa.css", "/index.html"]);
  });

  it("an update that is cut off leaves the older page and all of its files working", async () => {
    let page = PAGE;
    const w = worker((p) => {
      if (p === "/index.html") return res(page);
      if (p === "/assets/Show.v2.js") throw new TypeError("Failed to fetch");
      return site(p);
    });
    await w.message(ask());
    page = PAGE.replace("index.aaa.js", "index.v2.js");
    expect((await w.message(ask(["/assets/index.v2.js", "/assets/Show.v2.js"], ["/assets/index.v2.js"]))).ok).toBe(false);
    expect(w.cache().get("/index.html").body).toBe(PAGE);
    for (const f of FILES) expect(w.cache().get(f).body).toBe(`file ${f}`);
  });

  // REVIEW-R68, R68-W2. The live web server answers "200" with the app's page for a missing file.
  describe("when the site sends something else under a file's name (in the middle of a release)", () => {
    const wrong = {
      "the app's page": () => res(PAGE),
      "the app's page, said to be a program": () => res(PAGE, 200, "text/javascript"),
      "another build's file": () => res("other bytes", 200, "text/javascript"),
      "the right bytes, sent as a page (a browser refuses them)": (p) => res(`file ${p}`),
      "half of the file": (p) => res(`file ${p}`.slice(0, 9), 200, "text/javascript"),
    };
    it.each(Object.keys(wrong))("%s is not kept, and the next try puts it right", async (what) => {
      let mixed = true;
      const target = "/assets/ShowTextPage.ccc.js";
      const w = worker((p) => (mixed && p === target ? wrong[what](p) : site(p)));
      expect(await w.message(ask())).toEqual({ ok: false, reason: "files-missing" });
      expect(w.cache().has(target)).toBe(false);
      expect(w.cache().has("/index.html")).toBe(false);
      mixed = false;
      expect(await w.message(ask())).toEqual({ ok: true, files: 3 });
      expect(w.cache().get(target).body).toBe(`file ${target}`);
    });

    it.each(Object.keys(wrong))("a device that already holds %s repairs itself with the next list", async (what) => {
      const target = "/assets/ShowTextPage.ccc.js";
      const w = worker(site);
      await w.message(ask());
      w.cache().set(target, wrong[what](target));
      w.asked.length = 0;
      expect(await w.message(ask())).toEqual({ ok: true, files: 3 });
      expect(w.cache().get(target).body).toBe(`file ${target}`);
      expect(w.asked.map((a) => a.path).sort()).toEqual([target, "/index.html"]);
    });

    it("a page kept under a program file's name is thrown away when it is asked for, and the network answers", async () => {
      const w = worker(site);
      await w.message(ask());
      for (const f of ["/assets/index.aaa.js", "/assets/index.aaa.css"]) {
        w.cache().set(f, res(PAGE));
        expect((await w.request(f)).body).toBe(`file ${f}`);
        expect(w.cache().has(f)).toBe(false);
      }
    });

    it("a list without a fingerprint for every file is refused", async () => {
      const w = worker(site);
      expect(await w.message({ ...ask(), sha256: undefined })).toEqual({ ok: false, reason: "bad-list" });
      expect(await w.message({ ...ask(), sha256: hashes(FILES.slice(1)) })).toEqual({ ok: false, reason: "bad-list" });
      expect(await w.message({ ...ask(), sha256: { ...hashes(FILES), [FILES[0]]: "short" } })).toEqual({ ok: false, reason: "bad-list" });
      expect(w.asked).toEqual([]);
    });
  });

  it("two tabs with the lists of two builds are served one after the other", async () => {
    // the first list takes longer: side by side, it would end last and remove the second one's files
    const w = worker(async (p) => {
      if (p === "/assets/index.aaa.js") await new Promise((resolve) => setTimeout(resolve, 30));
      return p === "/index.html" ? res(PAGE + "/assets/index.v2.js") : site(p);
    });
    const next = ["/assets/index.v2.js", "/assets/Show.v2.js"];
    const replies = await Promise.all([w.message(ask()), w.message(ask(next, ["/assets/index.v2.js"]))]);
    expect(replies.map((r) => r.ok)).toEqual([true, true]);
    expect([...w.cache().keys()].sort()).toEqual(["/index.html", ...next].sort());
  });

  // REVIEW-R68, R68-W3. A version without offline mode cannot remove the worker: it goes by itself.
  describe("when the site has gone back to a version without offline mode", () => {
    const visit = async (net) => {
      let old = false;
      const w = worker((p) => (old ? net(p) : site(p)));
      await w.message(ask());
      w.stores.set("someone-elses", new Map());
      old = true;
      await w.request("/show", { mode: "navigate" }).catch(() => {});
      await w.after.last;
      return { gone: w.scope.registration.unregister.mock.calls.length === 1 && !w.stores.has("tm-offline-v1"), others: w.stores.has("someone-elses") };
    };
    it("it removes itself and only its own files, also where the server says 'not found'", async () => {
      expect(await visit(() => res(PAGE))).toEqual({ gone: true, others: true });
      expect(await visit((p) => (p === "/offline-files.json" ? res("no", 404) : res(PAGE)))).toEqual({ gone: true, others: true });
    });
    it("answering for the page that is still open does not make an empty store again", async () => {
      const w = worker((p) => (p.startsWith("/assets/") ? file(p) : res(PAGE)));
      await w.message(ask());
      await w.request("/show", { mode: "navigate" });
      await w.after.last;
      expect((await w.request("/assets/HomePage.fff.js")).body).toBe("file /assets/HomePage.fff.js");
      expect((await w.request("/show", { mode: "navigate" })).body).toBe(PAGE);
      expect([...w.stores.keys()]).toEqual([]);
    });
    it("it stays while the site is down, unreachable, or still has the list", async () => {
      const stays = { gone: false, others: true };
      expect(await visit(() => res("bad gateway", 502))).toEqual(stays);
      expect(await visit(() => res("404 page not found", 404, "text/plain"))).toEqual(stays); // a gateway with no server behind it
      expect(await visit(() => {
        throw new TypeError("Failed to fetch");
      })).toEqual(stays);
      expect(await visit(site)).toEqual(stays);
    });
  });

  it("refuses a list with anything that is not one of the app's own program files", async () => {
    const w = worker(site);
    const entry = ["/assets/index.aaa.js"];
    for (const bad of ["/api/v1/me", "/assets/../api/v1/me", "https://other.example/assets/x.js", "//other.example/assets/x.js", "/assets/x.js?token=1", "/index.html", 7]) {
      expect(await w.message(ask([...FILES, bad], entry))).toEqual({ ok: false, reason: "bad-list" });
    }
    expect(await w.message(ask(FILES, ["/assets/not-listed.js"]))).toEqual({ ok: false, reason: "bad-list" });
    expect(await w.message(ask([], entry))).toEqual({ ok: false, reason: "bad-list" });
    expect(await w.message(ask(Array.from({ length: 301 }, (_, i) => `/assets/f${i}.js`), ["/assets/f0.js"]))).toEqual({ ok: false, reason: "bad-list" });
    expect([...w.cache().keys()]).toEqual([]);
    expect(w.asked).toEqual([]);
    // any other message is not for it
    expect(await w.message({ type: "something-else", files: FILES, entry })).toBeUndefined();
  });

  it("a page comes from the network when the network answers", async () => {
    const w = worker(site);
    await w.message(ask());
    w.cache().set("/index.html", res("the kept page"));
    const answer = await w.request("/show", { mode: "navigate" });
    expect(answer.body).toBe("other"); // what the network said for /show, not the kept page
  });

  it("a page comes from the device when the network fails, is too slow, or says the server is down", async () => {
    let mode = "ok";
    const w = worker((p) => {
      if (mode === "fail") throw new TypeError("Failed to fetch");
      if (mode === "slow") return new Promise(() => {});
      if (mode === "down") return res("bad gateway", 502);
      return site(p);
    });
    await w.message(ask());
    mode = "fail";
    expect((await w.request("/show", { mode: "navigate" })).body).toBe(PAGE);
    expect((await w.request("/phrases", { mode: "navigate" })).body).toBe(PAGE);
    mode = "down";
    expect((await w.request("/pass", { mode: "navigate" })).body).toBe(PAGE);
    mode = "slow";
    vi.useFakeTimers();
    let settled = null;
    w.request("/show", { mode: "navigate" }).then((answer) => (settled = answer));
    await vi.advanceTimersByTimeAsync(4900);
    expect(settled).toBeNull(); // the network is given its five seconds first
    await vi.advanceTimersByTimeAsync(200);
    expect(settled.body).toBe(PAGE);
    vi.useRealTimers();
    // a "not found" from the server is an answer, and is passed on
    mode = "ok";
    const w2 = worker((p) => (p === "/index.html" || p.startsWith("/assets/") ? site(p) : res("nope", 404)));
    await w2.message(ask());
    expect((await w2.request("/nowhere", { mode: "navigate" })).status).toBe(404);
  });

  it("with nothing kept a page request simply goes to the network, also when that fails", async () => {
    const w = worker(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(w.request("/show", { mode: "navigate" })).rejects.toThrow("Failed to fetch");
  });

  it("a kept program file comes from the device; one that is not kept comes from the network and is not kept", async () => {
    let calls = 0;
    const w = worker((p) => {
      calls += 1;
      return site(p);
    });
    await w.message(ask());
    calls = 0;
    expect((await w.request("/assets/index.aaa.js")).body).toBe("file /assets/index.aaa.js");
    expect(calls).toBe(0);
    expect((await w.request("/assets/HomePage.fff.js")).body).toBe("file /assets/HomePage.fff.js");
    expect(calls).toBe(1);
    expect(w.cache().has("/assets/HomePage.fff.js")).toBe(false);
  });

  it("leaves everything else alone: the API, sockets, other sites, uploads, files opened in the tab", async () => {
    const w = worker(site);
    await w.message(ask());
    expect(w.request("/api/v1/me")).toBeUndefined();
    expect(w.request("/api/v1/me", { mode: "navigate" })).toBeUndefined();
    expect(w.request("/api/v1/language/explain", { method: "POST" })).toBeUndefined();
    expect(w.request("/ws/conversations/c1")).toBeUndefined();
    expect(w.request("/avatar/poses-v1.json.gz")).toBeUndefined();
    expect(w.request("/media/clip.mp4", { mode: "navigate" })).toBeUndefined();
    expect(w.request("/assets/index.aaa.js", { origin: "https://other.example" })).toBeUndefined();
    expect(w.request("/show", { mode: "navigate", origin: "https://other.example" })).toBeUndefined();
    expect(w.request("/assets/index.aaa.js?x=1")).toBeUndefined();
    expect(w.request("/assets/index.aaa.js", { method: "POST" })).toBeUndefined();
    expect(w.request("/index.html")).toBeUndefined(); // only as a page, never as a file for a script
  });

  it("takes over at once, and removes what an older version of itself kept", async () => {
    const w = worker(site);
    w.stores.set("tm-offline-v0", new Map([["/index.html", res("old")]]));
    w.stores.set("someone-elses", new Map());
    w.listeners.install({});
    expect(w.scope.skipWaiting).toHaveBeenCalled();
    let done;
    w.listeners.activate({ waitUntil: (p) => (done = p) });
    await done;
    expect([...w.stores.keys()]).toEqual(["someone-elses"]);
    expect(w.scope.clients.claim).toHaveBeenCalled();
  });

  it("is plain script that reads nothing a person wrote: no storage but its own files, no API address", () => {
    const { source } = worker(site);
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/localStorage|sessionStorage|indexedDB|cookie|import\s|export\s/);
    expect(code.match(/\/api\//g)).toHaveLength(1); // the one line that says: not for the API
  });
});

// --------------------------------------------------------------------------- the page's side

describe("the page's side of the service worker", () => {
  const LIST = { version: 2, entry: ["/assets/index.aaa.js"], files: FILES, sha256: hashes(FILES) };
  function browser({ list = LIST, listStatus = 200, listType = "application/json", answer = { ok: true, files: 3 } } = {}) {
    const posted = [];
    const active = {
      scriptURL: `${ORIGIN}/sw.js`,
      postMessage: (message, [port]) => {
        posted.push(message);
        port.onmessageFromPage?.(answer);
      },
    };
    const registration = { active, unregister: vi.fn(async () => true) };
    const nav = { serviceWorker: { register: vi.fn(async () => registration), ready: Promise.resolve(registration), getRegistrations: vi.fn(async () => [registration]) } };
    const fetchFn = vi.fn(async () => ({ ok: listStatus === 200, status: listStatus, headers: { get: () => listType }, json: async () => list }));
    const names = new Set(["tm-offline-v1", "pdf-cache"]);
    const cacheStore = { keys: async () => [...names], delete: async (name) => names.delete(name) };
    // A channel whose second port answers the first.
    function Channel() {
      this.port1 = {};
      this.port2 = { onmessageFromPage: (data) => this.port1.onmessage({ data }) };
    }
    const doc = document.implementation.createHTMLDocument("t");
    return { nav, fetchFn, Channel, doc, posted, registration, cacheStore, names };
  }

  it("registers the worker for the whole site, asks for the list afresh, hands it over, and marks the page ready", async () => {
    const b = browser();
    expect(await startOfflineShell(b)).toEqual({ ok: true, files: 3 });
    expect(b.nav.serviceWorker.register).toHaveBeenCalledWith(SW_URL, { scope: "/", updateViaCache: "none" });
    expect(SW_URL).toBe("/sw.js");
    expect(b.fetchFn).toHaveBeenCalledWith(FILES_URL, { cache: "no-store" });
    expect(b.posted).toEqual([ask()]);
    expect(b.doc.documentElement.getAttribute(STATE_ATTRIBUTE)).toBe("ready");
  });

  it("says why when the files are not kept, and never throws", async () => {
    const refused = browser({ answer: { ok: false, reason: "page-and-list-differ" } });
    expect(await startOfflineShell(refused)).toEqual({ ok: false, reason: "page-and-list-differ" });
    expect(refused.doc.documentElement.getAttribute(STATE_ATTRIBUTE)).toBe("page-and-list-differ");

    const noList = browser({ listStatus: 404 }); // a development server, or a gateway with nothing behind it
    expect(await startOfflineShell(noList)).toEqual({ ok: false, reason: "not-updated" });
    expect(noList.posted).toEqual([]);
    const cutOff = browser(); // the connection drops in the middle of the list
    cutOff.fetchFn.mockResolvedValue({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => Promise.reject(new TypeError("network error")) });
    expect(await startOfflineShell(cutOff)).toEqual({ ok: false, reason: "not-updated" });
    for (const b of [noList, cutOff]) {
      expect(b.registration.unregister).not.toHaveBeenCalled(); // what was kept before stays
      expect(b.names.has("tm-offline-v1")).toBe(true);
    }

    const bad = browser({ list: { ...LIST, files: [...FILES, "/api/v1/me"] } });
    expect(await startOfflineShell(bad)).toEqual({ ok: false, reason: "bad-list" });
    expect(bad.posted).toEqual([]);

    expect(await startOfflineShell({ nav: {}, fetchFn: vi.fn() })).toEqual({ ok: false, reason: "unsupported" });
    const throws = browser();
    throws.nav.serviceWorker.register = vi.fn(async () => {
      throw new Error("SecurityError");
    });
    expect(await startOfflineShell(throws)).toEqual({ ok: false, reason: "not-updated" });
  });

  it("takes everything away when the site has gone back to a version without the list (its page comes instead)", async () => {
    const b = browser({ listType: "text/html" });
    expect(await startOfflineShell(b)).toEqual({ ok: false, reason: "not-offered" });
    expect(b.nav.serviceWorker.register).not.toHaveBeenCalled();
    expect(b.registration.unregister).toHaveBeenCalledTimes(1);
    expect([...b.names]).toEqual(["pdf-cache"]);
    expect(b.posted).toEqual([]);
  });

  describe("trying again until the files are kept", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const failing = { ok: false, reason: "files-missing" };

    it("tries again by itself, less and less often, and stops once they are kept", async () => {
      const start = vi.fn(async () => failing);
      const stop = keepOfflineShell(start);
      await vi.advanceTimersByTimeAsync(0);
      expect(start).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(RETRY_MS[0]);
      expect(start).toHaveBeenCalledTimes(2);
      start.mockResolvedValue({ ok: true });
      await vi.advanceTimersByTimeAsync(RETRY_MS[1]);
      expect(start).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(24 * 3600 * 1000);
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
      expect(start).toHaveBeenCalledTimes(3);
      stop();
    });

    it("gives up after the last wait, and starts afresh when the connection comes back", async () => {
      const start = vi.fn(async () => failing);
      const stop = keepOfflineShell(start);
      await vi.advanceTimersByTimeAsync(24 * 3600 * 1000);
      expect(start).toHaveBeenCalledTimes(1 + RETRY_MS.length);
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
      expect(start).toHaveBeenCalledTimes(2 + RETRY_MS.length);
      // that one failed too: the waits start again from the shortest
      start.mockResolvedValue({ ok: true });
      await vi.advanceTimersByTimeAsync(RETRY_MS[0]);
      expect(start).toHaveBeenCalledTimes(3 + RETRY_MS.length);
      stop();
    });

    it("stops when the flag is taken away or the app closes, and does not go on in a browser without workers", async () => {
      const start = vi.fn(async () => failing);
      keepOfflineShell(start)();
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(24 * 3600 * 1000);
      expect(start).toHaveBeenCalledTimes(0);
      const never = vi.fn(async () => ({ ok: false, reason: "unsupported" }));
      const stop = keepOfflineShell(never);
      await vi.advanceTimersByTimeAsync(24 * 3600 * 1000);
      expect(never).toHaveBeenCalledTimes(1);
      stop();
    });
  });

  it("checks the list itself before handing it over", () => {
    expect(validList(LIST)).toBe(true);
    expect(validList({ ...LIST, version: 1 })).toBe(false);
    expect(validList({ ...LIST, sha256: undefined })).toBe(false);
    expect(validList({ ...LIST, sha256: hashes(FILES.slice(1)) })).toBe(false);
    expect(validList({ ...LIST, files: [] })).toBe(false);
    expect(validList({ ...LIST, entry: ["/assets/other.js"] })).toBe(false);
    expect(validList({ ...LIST, files: [...FILES, "/index.html"] })).toBe(false);
    expect(validList({ ...LIST, files: [...FILES, "/assets/../x"] })).toBe(false);
    expect(validList(null)).toBe(false);
    expect(validList("<!DOCTYPE html>")).toBe(false);
  });

  it("stopping unregisters TalkMotion's worker only, and deletes only what it kept", async () => {
    const b = browser();
    b.doc.documentElement.setAttribute(STATE_ATTRIBUTE, "ready");
    const other = { active: { scriptURL: `${ORIGIN}/other-sw.js` }, unregister: vi.fn() };
    b.nav.serviceWorker.getRegistrations = vi.fn(async () => [b.registration, other]);
    const names = new Set(["tm-offline-v1", "tm-offline-v0", "pdf-cache"]);
    const cacheStore = { keys: async () => [...names], delete: vi.fn(async (name) => names.delete(name)) };
    expect(await stopOfflineShell({ nav: b.nav, cacheStore, doc: b.doc })).toBe(1);
    expect(b.registration.unregister).toHaveBeenCalledTimes(1);
    expect(other.unregister).not.toHaveBeenCalled();
    expect([...names]).toEqual(["pdf-cache"]);
    expect(CACHE_PREFIX).toBe("tm-offline-");
    expect(b.doc.documentElement.hasAttribute(STATE_ATTRIBUTE)).toBe(false);
    // a browser without workers: nothing to do, nothing thrown
    expect(await stopOfflineShell({ nav: {}, cacheStore: undefined, doc: b.doc })).toBe(0);
  });
});

// --------------------------------------------------------------------------- last-known flags

describe("the account's last-known flags", () => {
  const store = () => {
    const data = new Map();
    return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data };
  };
  const FLAGS = { offline_mode: true, show_text: true, phrase_board: false, not_a_flag: true, workspace: "yes" };

  it("are kept only for a person with offline_mode, as names with true or false and the account's id", () => {
    const storage = store();
    expect(rememberLastFlags("u1", FLAGS, { storage, now: () => 1000 })).toBe(true);
    expect(JSON.parse(storage.getItem(LAST_FLAGS_KEY))).toEqual({ u: "u1", at: 1000, flags: { offline_mode: true, show_text: true, phrase_board: false } });
    // the server says the flag is off (or gives no flags): nothing is kept, and what was kept goes
    expect(rememberLastFlags("u1", { ...FLAGS, offline_mode: false }, { storage })).toBe(false);
    expect(storage.getItem(LAST_FLAGS_KEY)).toBeNull();
    rememberLastFlags("u1", FLAGS, { storage });
    expect(rememberLastFlags("u1", undefined, { storage })).toBe(false);
    expect(storage.getItem(LAST_FLAGS_KEY)).toBeNull();
    expect(rememberLastFlags(null, FLAGS, { storage })).toBe(false);
  });

  it("are read for the same account only, within the time limit; anything else found is removed", () => {
    const storage = store();
    rememberLastFlags("u1", FLAGS, { storage, now: () => 1000 });
    expect(readLastFlags("u1", { storage, now: () => 2000 })).toEqual({ offline_mode: true, show_text: true, phrase_board: false });
    expect(readLastFlags("u1", { storage, now: () => 1000 + LAST_FLAGS_MAX_AGE_MS })).not.toBeNull();
    expect(readLastFlags("u1", { storage, now: () => 1001 + LAST_FLAGS_MAX_AGE_MS })).toBeNull();
    expect(storage.getItem(LAST_FLAGS_KEY)).toBeNull();
    expect(LAST_FLAGS_MAX_AGE_MS).toBe(30 * 24 * 60 * 60 * 1000);

    rememberLastFlags("u1", FLAGS, { storage, now: () => 1000 });
    expect(readLastFlags("u2", { storage, now: () => 2000 })).toBeNull(); // another account
    expect(storage.getItem(LAST_FLAGS_KEY)).toBeNull();
    rememberLastFlags("u1", FLAGS, { storage, now: () => 1000 });
    expect(readLastFlags(null, { storage, now: () => 2000 })).toBeNull(); // nobody's session on the device

    for (const bad of ["not json", JSON.stringify({ u: "u1", at: 1000, flags: { show_text: true } }), JSON.stringify({ u: "u1", flags: FLAGS }), JSON.stringify({ u: "u1", at: 5000, flags: FLAGS })]) {
      storage.setItem(LAST_FLAGS_KEY, bad);
      expect(readLastFlags("u1", { storage, now: () => 2000 })).toBeNull();
      expect(storage.getItem(LAST_FLAGS_KEY)).toBeNull();
    }
  });

  it("go at sign-out, when the session is refused, and when another person signs in", () => {
    expect(PERSONAL_DEVICE_KEYS).toContain(LAST_FLAGS_KEY);
    expect(ACCOUNT_COPY_KEYS).toContain(LAST_FLAGS_KEY);
    rememberLastFlags("u1", FLAGS);
    expect(localStorage.getItem(LAST_FLAGS_KEY)).not.toBeNull();
    clearAccountCopies();
    expect(localStorage.getItem(LAST_FLAGS_KEY)).toBeNull();
    rememberLastFlags("u1", FLAGS);
    clearPersonalDeviceData();
    expect(localStorage.getItem(LAST_FLAGS_KEY)).toBeNull();
    rememberLastFlags("u1", FLAGS);
    forgetLastFlags();
    expect(localStorage.getItem(LAST_FLAGS_KEY)).toBeNull();
  });

  it("in the store they are marked as the device's, and the server's answer replaces them", () => {
    let state = flagsReducer(undefined, setLastKnownFlags({ offline_mode: true, show_text: true }));
    expect(state.source).toBe("device");
    expect(state.values.show_text).toBe(true);
    state = flagsReducer(state, setServerFlags({ offline_mode: true, show_text: false }));
    expect(state.source).toBe("server");
    expect(state.values.show_text).toBe(false);
    state = flagsReducer(flagsReducer(undefined, setLastKnownFlags({ show_text: true })), clearServerFlags());
    expect(state.source).toBe("env");
    expect(state.values.show_text).toBe(false);
  });
});

// --------------------------------------------------------------------------- the notice

function setOnline(value) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value });
  act(() => {
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });
}

describe("the notice while there is no connection", () => {
  const ALL = { offline_mode: true, show_text: true, phrase_board: true, communication_pass: true };
  const show = (flags, pathname = "/dashboard") =>
    renderWithProviders(<OfflineNotice pathname={pathname} />, { preloadedState: { flags: flagsState(flags) } });
  afterEach(() => {
    Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => true });
  });

  it("says in words that there is no connection and which pages still work, as links", () => {
    show(ALL);
    expect(screen.queryByRole("status")).toBeNull(); // connected: nothing
    setOnline(false);
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("No internet connection. Most of TalkMotion needs one. These still work on this device:");
    expect(screen.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Show text", "/show"],
      ["My phrases", "/phrases"],
      ["Communication Pass", "/pass"],
    ]);
    setOnline(true);
    expect(screen.queryByRole("status")).toBeNull(); // it goes by itself
  });

  it("offers only the pages this person has", () => {
    setOnline(false);
    show({ offline_mode: true, show_text: true });
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/show"]);
  });

  it("with none of them it promises nothing", () => {
    setOnline(false);
    show({ offline_mode: true });
    expect(screen.getByRole("status").textContent).toContain("TalkMotion needs one. It carries on by itself when the connection is back.");
    expect(screen.queryAllByRole("link")).toEqual([]);
  });

  it("on one of those pages it says that this page works, and does not link the page to itself", () => {
    setOnline(false);
    show(ALL, "/show");
    expect(screen.getByRole("status").textContent).toContain("This page still works. So do:");
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/phrases", "/pass"]);
    expect(screen.queryByText("Show text")).toBeNull();
  });

  it("on the only such page this person has, it says just that this page works", () => {
    setOnline(false);
    show({ offline_mode: true, show_text: true }, "/show");
    expect(screen.getByRole("status").textContent.trim()).toBe("No internet connection. This page still works.");
    expect(screen.queryAllByRole("link")).toEqual([]);
  });

  it("is not shown in a conversation, which has its own words for it, nor without the flag", () => {
    setOnline(false);
    for (const pathname of ["/conversation/abc", "/join/XYZ234", "/c/XYZ234", "/join"]) {
      const view = show(ALL, pathname);
      expect(screen.queryByRole("status")).toBeNull();
      view.unmount();
    }
    // the start page of a conversation is an ordinary page
    const start = show(ALL, "/conversation");
    expect(screen.getByRole("status")).toBeTruthy();
    start.unmount();
    show({ show_text: true, phrase_board: true });
    expect(screen.queryByRole("status")).toBeNull();
  });

  // A device can say it has a network when TalkMotion cannot be reached through it.
  describe("where the app says it cannot reach the server", () => {
    const wall = (flags, pathname = "/dashboard") =>
      renderWithProviders(<OfflineNotice pathname={pathname} unreachable />, { preloadedState: { flags: flagsState(flags) } });

    it("names the pages that work, also when the device believes it has a network", () => {
      wall(ALL);
      const notice = screen.getByRole("status");
      expect(notice.textContent).toContain("Some pages work without the server. These work on this device:");
      expect(notice.textContent).not.toContain("No internet connection"); // the device has not said so
      expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/show", "/phrases", "/pass"]);
    });

    it("says nothing when no such page is this person's, and nothing without the flag", () => {
      const none = wall({ offline_mode: true });
      expect(screen.queryByRole("status")).toBeNull();
      none.unmount();
      wall({ show_text: true, phrase_board: true, communication_pass: true });
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("with no network it is the same notice as on every page", () => {
      setOnline(false);
      wall(ALL);
      expect(screen.getByRole("status").textContent).toContain("No internet connection. Most of TalkMotion needs one. These still work on this device:");
    });
  });
});

describe("a page that could not be loaded", () => {
  let quiet;
  beforeEach(() => {
    quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    quiet.mockRestore();
    Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => true });
  });

  const reload = vi.fn();
  beforeEach(() => reload.mockClear());
  const fallback = ({ error }) => (isLoadFailure(error) ? <PageNotLoaded reload={reload} pathname="/dashboard" /> : null);
  function Page({ fail }) {
    if (fail.current) throw fail.current;
    return <p>the page</p>;
  }
  const ALL = { offline_mode: true, show_text: true, phrase_board: true, communication_pass: true };

  it("knows a failed load from any other error, in each browser's words", () => {
    expect(isLoadFailure(new TypeError("Failed to fetch dynamically imported module: https://x/assets/HomePage.fff.js"))).toBe(true);
    expect(isLoadFailure(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(isLoadFailure(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isLoadFailure(new Error("Unable to preload CSS for /assets/HomePage.css"))).toBe(true);
    expect(isLoadFailure(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(false);
    expect(isLoadFailure(null)).toBe(false);
  });

  it("says the page needs a connection and what works without one, and loads the app again when the network is back", () => {
    setOnline(false);
    const fail = { current: new TypeError("Failed to fetch dynamically imported module: /assets/HomePage.fff.js") };
    renderWithProviders(
      <ErrorBoundary fallback={fallback}>
        <Page fail={fail} />
      </ErrorBoundary>,
      { preloadedState: { flags: flagsState(ALL) } }
    );
    expect(screen.getByText("This page needs an internet connection")).toBeTruthy();
    expect(screen.getByText(/It could not be loaded, and opens by itself when the connection is back\. These work without a connection:/)).toBeTruthy();
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/show", "/phrases", "/pass"]);
    expect(screen.queryByText("Something went wrong on this page")).toBeNull();
    // Nothing is loaded again by itself while there is no network.
    expect(reload).not.toHaveBeenCalled();
    // "Try again" loads the app again: a file that failed to load stays failed until then.
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalledTimes(1);
    // The network is back: once more, by itself, and only at that moment.
    setOnline(true);
    expect(reload).toHaveBeenCalledTimes(2);
    setOnline(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("shown while the device says it has a network, it loads nothing again by itself", () => {
    // The server cannot be reached though the device is on a network: loading again by itself
    // would show this same message again, and again.
    const fail = { current: new TypeError("Failed to fetch dynamically imported module: /assets/HomePage.fff.js") };
    renderWithProviders(
      <ErrorBoundary fallback={fallback}>
        <Page fail={fail} />
      </ErrorBoundary>,
      { preloadedState: { flags: flagsState(ALL) } }
    );
    expect(screen.getByText("This page needs an internet connection")).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  it("any other error keeps the usual message", () => {
    const fail = { current: new TypeError("Cannot read properties of undefined") };
    renderWithProviders(
      <ErrorBoundary fallback={fallback}>
        <Page fail={fail} />
      </ErrorBoundary>,
      { preloadedState: { flags: flagsState(ALL) } }
    );
    expect(screen.getByText("Something went wrong on this page")).toBeTruthy();
    expect(screen.queryByText("This page needs an internet connection")).toBeNull();
  });
});
