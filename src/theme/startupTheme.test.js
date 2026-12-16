/**
 * The first-paint theme (finding P1-2). The inline script in index.html is run here as it is in
 * the browser, against the same cases as startupTheme(), so the two cannot drift apart.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RESOLVED_KEY, accountFromToken, rememberStartupTheme, startupTheme, storedAccount } from "./startupTheme";

const b64url = (obj) => btoa(JSON.stringify(obj)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwtFor = (sub) => `${b64url({ alg: "HS256" })}.${b64url({ sub, type: "refresh" })}.sig`;

function memoryStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const html = readFileSync(join(__dirname, "..", "..", "index.html"), "utf8");
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("tm_theme_resolved"));

/** Run index.html's script with this storage; returns the data-theme it set. */
function runInlineScript(store) {
  let painted = null;
  const documentStub = { documentElement: { setAttribute: (name, value) => name === "data-theme" && (painted = value) } };
  new Function("localStorage", "document", "atob", inline)(store, documentStub, (s) => atob(s));
  return painted;
}

const ALICE = "6f1f7d3c-0000-4000-8000-00000000a11c";
const BOB = "6f1f7d3c-0000-4000-8000-000000000b0b";
const record = (t, u) => JSON.stringify({ t, u });

const CASES = [
  ["nothing saved", {}, "light"],
  ["signed out, saved signed out", { [RESOLVED_KEY]: record("dark", null) }, "dark"],
  ["signed in, saved for the same account", { tm_refresh_token: jwtFor(ALICE), [RESOLVED_KEY]: record("high-contrast", ALICE) }, "high-contrast"],
  ["signed in, saved for another account", { tm_refresh_token: jwtFor(BOB), [RESOLVED_KEY]: record("dark", ALICE) }, "light"],
  ["signed out, saved for an account", { [RESOLVED_KEY]: record("dark", ALICE) }, "light"],
  ["signed in, saved signed out", { tm_refresh_token: jwtFor(ALICE), [RESOLVED_KEY]: record("dark", null) }, "light"],
  ["old plain record", { [RESOLVED_KEY]: "dark" }, "light"],
  ["damaged record", { [RESOLVED_KEY]: "{not json" }, "light"],
  ["unknown theme", { [RESOLVED_KEY]: record("purple", null) }, "light"],
  ["light is never painted from the record", { [RESOLVED_KEY]: record("light", null) }, "light"],
  ["token that is not a JWT counts as no account", { tm_refresh_token: "opaque", [RESOLVED_KEY]: record("dark", null) }, "dark"],
];

describe("first-paint theme", () => {
  it("finds the account inside a refresh token", () => {
    expect(accountFromToken(jwtFor(ALICE))).toBe(ALICE);
    expect(accountFromToken("opaque")).toBeNull();
    expect(accountFromToken(null)).toBeNull();
    expect(storedAccount(memoryStorage({ tm_refresh_token: jwtFor(BOB) }))).toBe(BOB);
  });

  it("index.html has the first-paint script", () => {
    expect(inline).toBeTruthy();
  });

  it.each(CASES)("%s", (_name, entries, expected) => {
    expect(startupTheme(memoryStorage(entries))).toBe(expected);
    expect(runInlineScript(memoryStorage(entries))).toBe(expected);
  });

  it("remembers dark and high contrast with the account, and forgets light", () => {
    const store = memoryStorage();
    rememberStartupTheme("dark", ALICE, store);
    expect(JSON.parse(store.getItem(RESOLVED_KEY))).toEqual({ t: "dark", u: ALICE });
    rememberStartupTheme("high-contrast", null, store);
    expect(JSON.parse(store.getItem(RESOLVED_KEY))).toEqual({ t: "high-contrast", u: null });
    rememberStartupTheme("light", ALICE, store);
    expect(store.getItem(RESOLVED_KEY)).toBeNull();
  });

  it("survives storage that throws (private browsing)", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => {} };
    expect(startupTheme(broken)).toBe("light");
    expect(runInlineScript(broken)).toBe("light");
    expect(() => rememberStartupTheme("dark", ALICE, broken)).not.toThrow();
  });
});
