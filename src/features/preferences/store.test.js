import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultPrefs, withChanges } from "./prefs";

/**
 * How the preferences store reconciles this device with the account (Deaf-first WP3): sign-in,
 * sign-out, another account on the same device, slow answers, outages and a second tab.
 *
 * The fake server applies each request when it arrives (like the real one) and can hold its
 * answer back, so a slow answer arrives after newer choices were made.
 */

const http = vi.hoisted(() => ({ token: null, stored: false, apiFetch: vi.fn() }));
vi.mock("../../api/http", () => ({
  apiFetch: (...args) => http.apiFetch(...args),
  getAccessToken: () => http.token,
  hasStoredSession: () => http.stored,
}));

const {
  ACCOUNT_KEY,
  flush,
  getPreferences,
  getPreferencesStatus,
  getSavedPreferences,
  resetPreferencesForTests,
  setAccountUser,
  setPreference,
  setPreferencesEnabled,
  setPreview,
  stamp,
  syncAccount,
} = await import("./store");

const BASE_TIME = Date.UTC(2026, 11, 15, 12, 0, 0);
const err = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

/** One fake account server per user id. */
function fakeServer() {
  const accounts = new Map();
  let clock = 0;
  const held = [];
  const server = {
    hold: false,
    down: null, // an error every request gets
    requests: [],
    user: null, // whose token is in use
    doc: (user) => accounts.get(user)?.doc ?? null,
    seed(user, changes) {
      clock += 1;
      accounts.set(user, { doc: withChanges(defaultPrefs(), changes), at: clock });
    },
    release() {
      while (held.length) held.shift()();
    },
    releaseOne(index = 0) {
      held.splice(index, 1)[0]();
    },
    get heldCount() {
      return held.length;
    },
  };
  const out = (user) => {
    const row = accounts.get(user);
    return row
      ? { preferences: row.doc, updated_at: new Date(BASE_TIME + row.at).toISOString().replace("Z", "000+00:00"), saved: true }
      : { preferences: defaultPrefs(), updated_at: null, saved: false };
  };
  http.apiFetch.mockImplementation((path, opts = {}) => {
    const method = opts.method || "GET";
    const user = server.user;
    server.requests.push({ method, body: opts.body, headers: opts.headers, user });
    let result;
    let failure = server.down;
    if (!failure) {
      if (method === "GET") result = out(user);
      else if (method === "PUT") {
        if (opts.headers?.["If-None-Match"] === "*" && accounts.has(user)) failure = err(412);
        else {
          clock += 1;
          accounts.set(user, { doc: opts.body, at: clock });
          result = out(user);
        }
      } else if (method === "PATCH") {
        clock += 1;
        const before = accounts.get(user)?.doc ?? defaultPrefs();
        accounts.set(user, { doc: withChanges(before, opts.body.changes), at: clock });
        result = out(user);
      }
    }
    return new Promise((resolve, reject) => {
      const deliver = () => (failure ? reject(failure) : resolve(JSON.parse(JSON.stringify(result))));
      if (server.hold) held.push(deliver);
      else deliver();
    });
  });
  return server;
}

/** A refresh token whose payload names `user` (the store reads only "sub", never the signature). */
const jwt = (user) => `${btoa(JSON.stringify({ alg: "none" }))}.${btoa(JSON.stringify({ sub: user, type: "refresh" })).replace(/=+$/, "")}.sig`;
function storeSession(user) {
  http.stored = true;
  localStorage.setItem("tm_refresh_token", jwt(user));
}

const idle = () => vi.waitFor(() => expect(["saved", "offline", "unavailable", "device"]).toContain(getPreferencesStatus().state));

function signIn(server, user) {
  http.token = `token-${user}`;
  storeSession(user);
  server.user = user;
  setAccountUser(user);
}

function signOut(server) {
  http.token = null;
  http.stored = false;
  localStorage.removeItem("tm_refresh_token");
  server.user = null;
  setAccountUser(null);
}

let server;
beforeEach(() => {
  localStorage.clear();
  http.apiFetch.mockReset();
  http.token = null;
  http.stored = false;
  resetPreferencesForTests();
  server = fakeServer();
  setPreferencesEnabled(true);
});
afterEach(() => {
  resetPreferencesForTests();
  localStorage.clear();
});

describe("signed out", () => {
  it("keeps changes on this device only, and sends nothing", async () => {
    setAccountUser(null);
    setPreference("accessibility.text_size", "xl");
    expect(getPreferences().accessibility.text_size).toBe("xl");
    expect(JSON.parse(localStorage.getItem("tm_prefs")).accessibility.text_size).toBe("xl");
    await flush();
    expect(http.apiFetch).not.toHaveBeenCalled();
  });
});

describe("signing in", () => {
  it("makes this device's choices the account's first copy, so nothing on screen changes", async () => {
    localStorage.setItem("tm_conv_text_size", "l"); // an older choice on this device
    setAccountUser(null);
    setPreference("accessibility.text_size", "xl");
    signIn(server, "ana");
    expect(getPreferences().accessibility.text_size).toBe("xl"); // before the server answers
    await vi.waitFor(() => expect(getPreferencesStatus().state).toBe("saved"));
    const put = server.requests.find((r) => r.method === "PUT");
    expect(put.headers).toEqual({ "If-None-Match": "*" });
    expect(server.doc("ana").accessibility.text_size).toBe("xl");
    expect(server.doc("ana").accessibility.caption_size).toBe("l");
    expect(getPreferences().accessibility.text_size).toBe("xl");
  });

  it("uses the account's saved copy when there is one", async () => {
    server.seed("ana", { "accessibility.text_size": "l", "accessibility.signer_window.corner": "tl" });
    setPreference("accessibility.text_size", "s"); // this device, signed out
    signIn(server, "ana");
    await vi.waitFor(() => expect(getPreferences().accessibility.text_size).toBe("l"));
    expect(getPreferences().accessibility.signer_window.corner).toBe("tl");
    expect(server.requests.some((r) => r.method === "PUT")).toBe(false);
  });

  it("uses the other device's copy if it saved first (never replaces a saved document)", async () => {
    server.hold = true;
    signIn(server, "ana");
    await vi.waitFor(() => expect(server.heldCount).toBe(1)); // GET: nothing saved yet
    server.seed("ana", { "accessibility.contrast": "high" }); // the phone saves meanwhile
    server.hold = false;
    server.release();
    await vi.waitFor(() => expect(getPreferences().accessibility.contrast).toBe("high"));
    expect(server.requests.map((r) => r.method)).toEqual(["GET", "PUT", "GET"]);
  });

  it("does not wait on the server: changes made before it answers are kept and sent", async () => {
    server.seed("ana", { "accessibility.text_size": "l" });
    server.hold = true;
    signIn(server, "ana");
    setPreference("accessibility.line_spacing", "loose");
    expect(getPreferences().accessibility.line_spacing).toBe("loose");
    server.hold = false;
    server.release();
    await vi.waitFor(() => expect(server.doc("ana").accessibility.line_spacing).toBe("loose"));
    expect(getPreferences().accessibility.text_size).toBe("l");
    expect(getPreferences().accessibility.line_spacing).toBe("loose");
  });
});

describe("changes while signed in", () => {
  beforeEach(async () => {
    server.seed("ana", {});
    signIn(server, "ana");
    await idle();
    server.requests.length = 0;
  });

  it("are sent as only the settings that changed", async () => {
    setPreference("accessibility.caption_size", "xl");
    setPreference("accessibility.signer_window.size", "l");
    await flush();
    const patches = server.requests.filter((r) => r.method === "PATCH");
    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ changes: { "accessibility.caption_size": "xl", "accessibility.signer_window.size": "l" } });
    expect(getPreferencesStatus()).toMatchObject({ state: "saved", pending: 0 });
  });

  it("keep another device's change to a different setting (field by field, not the whole document)", async () => {
    server.seed("ana", { "accessibility.contrast": "high" }); // the phone, meanwhile
    setPreference("accessibility.text_size", "xl");
    await flush();
    expect(server.doc("ana").accessibility.contrast).toBe("high");
    expect(server.doc("ana").accessibility.text_size).toBe("xl");
    expect(getPreferences().accessibility.contrast).toBe("high");
  });

  it("a slow answer never brings back a setting changed since", async () => {
    server.hold = true;
    setPreference("accessibility.theme", "dark");
    const first = flush();
    await vi.waitFor(() => expect(server.heldCount).toBe(1));
    setPreference("accessibility.theme", "light"); // the newer choice
    expect(getPreferences().accessibility.theme).toBe("light");
    server.releaseOne(); // the answer for "dark" arrives late
    await vi.waitFor(() => expect(server.heldCount).toBe(1)); // and "light" is on its way
    expect(getPreferences().accessibility.theme).toBe("light");
    server.hold = false;
    server.release();
    await first;
    await vi.waitFor(() => expect(server.doc("ana").accessibility.theme).toBe("light"));
    expect(getPreferences().accessibility.theme).toBe("light");
    expect(getPreferencesStatus().pending).toBe(0);
  });

  it("an older read that answers late is ignored", async () => {
    server.hold = true;
    const read = syncAccount(); // reads the copy as it is now
    await vi.waitFor(() => expect(server.heldCount).toBe(1));
    setPreference("accessibility.text_size", "xl");
    const write = flush(); // the server applies this after the read
    await vi.waitFor(() => expect(server.heldCount).toBe(2));
    server.releaseOne(1); // the write's answer first
    await write;
    server.releaseOne(0); // then the older read
    await read;
    expect(getPreferences().accessibility.text_size).toBe("xl");
    expect(getSavedPreferences().accessibility.text_size).toBe("xl");
  });

  it("send only one request at a time, then whatever changed meanwhile", async () => {
    server.hold = true;
    setPreference("accessibility.text_size", "l");
    const first = flush();
    setPreference("accessibility.line_spacing", "relaxed");
    flush();
    await vi.waitFor(() => expect(server.heldCount).toBe(1));
    server.hold = false;
    server.release();
    await first;
    await vi.waitFor(() => expect(server.doc("ana").accessibility.line_spacing).toBe("relaxed"));
    const patches = server.requests.filter((r) => r.method === "PATCH").map((r) => r.body.changes);
    expect(patches).toEqual([{ "accessibility.text_size": "l" }, { "accessibility.line_spacing": "relaxed" }]);
  });
});

describe("outages and connectivity", () => {
  it("keeps working from the copy in use when the server cannot be reached, and sends later", async () => {
    server.seed("ana", { "accessibility.text_size": "l" });
    signIn(server, "ana");
    await vi.waitFor(() => expect(getPreferencesStatus().state).toBe("saved"));
    server.down = err(0);
    setPreference("accessibility.caption_size", "xl");
    expect(await flush()).toBe(false);
    expect(getPreferences().accessibility.caption_size).toBe("xl");
    expect(getPreferencesStatus()).toMatchObject({ state: "offline", pending: 1 });
    // Kept on this device through a reload.
    expect(JSON.parse(localStorage.getItem(ACCOUNT_KEY)).pending).toEqual({ "accessibility.caption_size": "xl" });
    server.down = null;
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(server.doc("ana").accessibility.caption_size).toBe("xl"));
    await vi.waitFor(() => expect(getPreferencesStatus()).toMatchObject({ state: "saved", pending: 0 }));
  });

  it("while the sign-in cannot be checked, uses the copy kept for that sign-in", () => {
    localStorage.setItem(
      ACCOUNT_KEY,
      JSON.stringify({ user: "ana", base: withChanges(defaultPrefs(), { "accessibility.text_size": "xl" }), stamp: null, saved: true, pending: {} })
    );
    storeSession("ana"); // a stored sign-in; the API has not answered (or is down)
    resetPreferencesForTests();
    expect(getPreferences().accessibility.text_size).toBe("xl");
  });

  it("never shows or writes another account's kept copy while a stored sign-in is checked (review S1/S2)", async () => {
    // Ana signed out with an unsent change, so the device keeps her copy for her next sign-in.
    const anas = { user: "ana", base: withChanges(defaultPrefs(), {}), stamp: null, saved: true, pending: { "accessibility.text_size": "xl" } };
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(anas));
    // Ben's sign-in is stored; /me has not answered, or answers 503.
    storeSession("ben");
    resetPreferencesForTests();
    setPreferencesEnabled(true);
    expect(getPreferences().accessibility.text_size).toBe("m"); // not Ana's xl (S1)
    setPreference("accessibility.line_spacing", "loose"); // Ben saves on the settings page (S2)
    expect(getPreferences().accessibility.line_spacing).toBe("loose");
    expect(JSON.parse(localStorage.getItem(ACCOUNT_KEY))).toEqual(anas); // Ana's copy untouched
    expect(JSON.parse(localStorage.getItem("tm_prefs")).accessibility.line_spacing).toBe("loose"); // this device's copy
    // Ben's sign-in ends; Ana signs in on the same device: only her own change reaches her account.
    signOut(server);
    server.seed("ana", {});
    signIn(server, "ana");
    await vi.waitFor(() => expect(server.doc("ana").accessibility.text_size).toBe("xl"));
    await idle();
    expect(server.doc("ana").accessibility.line_spacing).not.toBe("loose");
  });

  it("uses no kept copy while a stored sign-in without a readable account is checked", () => {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ user: "ana", base: withChanges(defaultPrefs(), { "accessibility.text_size": "xl" }), stamp: null, saved: true, pending: {} }));
    http.stored = true;
    localStorage.setItem("tm_refresh_token", "not-a-jwt");
    resetPreferencesForTests();
    expect(getPreferences().accessibility.text_size).toBe("m");
  });

  it("keeps the choices on this device when the account does not have preferences (404)", async () => {
    server.down = err(404);
    signIn(server, "ana");
    await vi.waitFor(() => expect(getPreferencesStatus().state).toBe("unavailable"));
    setPreference("accessibility.text_size", "l");
    expect(getPreferences().accessibility.text_size).toBe("l");
  });
});

describe("accounts on one device", () => {
  it("never shows one account's preferences to another", async () => {
    server.seed("ana", { "accessibility.text_size": "xl", "accessibility.contrast": "high", favourites: ["learn"] });
    signIn(server, "ana");
    await vi.waitFor(() => expect(getPreferences().accessibility.text_size).toBe("xl"));
    signOut(server);
    expect(getPreferences().accessibility.text_size).toBe("m"); // this device's own copy
    expect(localStorage.getItem(ACCOUNT_KEY)).toBeNull(); // nothing of Ana's left behind
    server.seed("ben", { "accessibility.line_spacing": "loose" });
    signIn(server, "ben");
    expect(getPreferences().accessibility.contrast).toBe("standard");
    expect(getPreferences().favourites).toEqual([]);
    await vi.waitFor(() => expect(getPreferences().accessibility.line_spacing).toBe("loose"));
    expect(getPreferences().accessibility.text_size).toBe("m");
  });

  it("drops a late answer meant for the account that signed out", async () => {
    server.seed("ana", {});
    signIn(server, "ana");
    await idle();
    server.hold = true;
    setPreference("accessibility.text_size", "xl");
    const late = flush();
    await vi.waitFor(() => expect(server.heldCount).toBe(1));
    signOut(server);
    server.seed("ben", {});
    server.hold = false;
    signIn(server, "ben");
    server.release(); // Ana's answer arrives while Ben is signed in
    await late;
    await idle();
    expect(getPreferences().accessibility.text_size).toBe("m");
  });

  it("keeps unsent changes for the same account's next sign-in only", async () => {
    server.seed("ana", {});
    signIn(server, "ana");
    await idle();
    server.down = err(0);
    setPreference("accessibility.text_size", "xl");
    await flush();
    signOut(server);
    expect(JSON.parse(localStorage.getItem(ACCOUNT_KEY)).user).toBe("ana"); // waiting to be sent
    expect(getPreferences().accessibility.text_size).toBe("m");
    server.down = null;
    signIn(server, "ana");
    await vi.waitFor(() => expect(server.doc("ana").accessibility.text_size).toBe("xl"));
    // Another account signing in instead would never see it:
    signOut(server);
    expect(localStorage.getItem(ACCOUNT_KEY)).toBeNull();
  });

  it("drops a stored copy that turns out to belong to someone else", async () => {
    localStorage.setItem(
      ACCOUNT_KEY,
      JSON.stringify({ user: "ana", base: withChanges(defaultPrefs(), { "accessibility.text_size": "xl" }), stamp: null, saved: true, pending: {} })
    );
    storeSession("ben");
    resetPreferencesForTests();
    setPreferencesEnabled(true);
    server.seed("ben", {});
    signIn(server, "ben");
    expect(getPreferences().accessibility.text_size).toBe("m");
    expect(JSON.parse(localStorage.getItem(ACCOUNT_KEY)).user).toBe("ben");
  });
});

describe("preview", () => {
  it("shows the settings page's choices everywhere without keeping them", async () => {
    setAccountUser(null);
    const draft = withChanges(getPreferences(), { "accessibility.text_size": "xl" });
    setPreview(draft);
    expect(getPreferences().accessibility.text_size).toBe("xl");
    expect(getSavedPreferences().accessibility.text_size).toBe("m");
    setPreview(null);
    expect(getPreferences().accessibility.text_size).toBe("m");
    expect(JSON.parse(localStorage.getItem("tm_prefs") || "null")).toBeNull();
  });
});

describe("another tab", () => {
  it("picks up a change made in another tab", () => {
    setAccountUser(null);
    expect(getPreferences().accessibility.text_size).toBe("m");
    localStorage.setItem("tm_prefs", JSON.stringify(withChanges(defaultPrefs(), { "accessibility.text_size": "l" })));
    window.dispatchEvent(new StorageEvent("storage", { key: "tm_prefs" }));
    expect(getPreferences().accessibility.text_size).toBe("l");
  });
});

describe("server times", () => {
  it("order answers to the microsecond", () => {
    expect(stamp("2026-12-15T12:00:00.000002+00:00")).toBeGreaterThan(stamp("2026-12-15T12:00:00.000001+00:00"));
    expect(stamp(null)).toBe(-1);
  });
});

describe("an API that refuses the document (R-3: this web on the older API)", () => {
  it("first save refused (422): not called saved, and the choice stays on this device", async () => {
    setAccountUser(null);
    setPreference("accessibility.text_size", "xl");
    http.apiFetch.mockImplementation((path, opts = {}) =>
      (opts.method || "GET") === "GET"
        ? Promise.resolve({ preferences: defaultPrefs(), updated_at: null, saved: false })
        : Promise.reject(err(422))
    );
    http.token = "token-ana";
    storeSession("ana");
    setAccountUser("ana");
    await vi.waitFor(() => expect(getPreferencesStatus().state).toBe("rejected"));
    expect(getPreferencesStatus().state).not.toBe("saved");
    expect(getPreferences().accessibility.text_size).toBe("xl");
  });

  it("a change refused (422): not called saved, kept on this device and not dropped", async () => {
    signIn(server, "ana");
    await vi.waitFor(() => expect(getPreferencesStatus().state).toBe("saved"));
    server.down = err(422);
    setPreference("accessibility.text_size", "l");
    await flush();
    expect(getPreferencesStatus().state).toBe("rejected");
    expect(getPreferencesStatus().pending).toBe(1);
    expect(getPreferences().accessibility.text_size).toBe("l");
    // A later server that takes it gets it, with the next change.
    server.down = null;
    setPreference("accessibility.caption_size", "xl");
    await flush();
    expect(getPreferencesStatus().state).toBe("saved");
    expect(server.doc("ana").accessibility.text_size).toBe("l");
  });
});
