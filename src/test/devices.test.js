/**
 * The frame of the portable browser journeys (e2e/devices), with no browser: what a record says
 * when a check fails, stops, or cannot be made, and which addresses it may be pointed at.
 * It is test code; this test is here because the unit tests run on every change.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineJourney } from "../../e2e/devices/journey.mjs";
import { checkBaseUrl, checkPeople, staging } from "../../e2e/devices/places.mjs";
import { startRecord } from "../../e2e/devices/record.mjs";
import { TARGETS, hasKeyboard, openTarget } from "../../e2e/devices/targets.mjs";

let out;
beforeEach(() => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), "tm-devices-"));
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(out, { recursive: true, force: true });
});

const about = { items: ["A-1"], notCovered: "a person" };
const parts = [
  { id: "one", title: "one is so", ...about },
  { id: "two", title: "two is so", ...about, needs: "stand-in", why: "only there" },
  { id: "three", title: "three is so", ...about, needs: "keyboard" },
];

/** Runs a journey on a browser that is not there, and gives what the record says. */
async function run(play, { environment = "stand-in", keyboard = true, outside = [], more = {} } = {}) {
  const journey = defineJourney({ name: "j", parts, play, ...more });
  const closed = [];
  const page = { screenshot: ({ path: file }) => fs.writeFileSync(file, "picture"), close: async () => closed.push("page") };
  const context = { newPage: async () => page, close: async () => closed.push("context") };
  const place = {
    environment,
    api: { commit: "api" },
    isolation: environment === "staging" ? [["alone", true, "seen"]] : null,
    open: async () => ({ port: 1, server: null, enter: async () => {}, failures: [], outside, close: async () => closed.push("site") }),
  };
  const target = { keyboard, reach: async () => {}, newContext: async () => context };
  const record = await startRecord({ out, name: "t", app: {}, flags: {}, known: journey.checks({ environment, keyboard }), place });
  await journey.run({ target, place, record, out, settings: {} });
  const fine = record.finish();
  const written = JSON.parse(fs.readFileSync(path.join(out, `${record.run_id}.json`), "utf8"));
  return { fine, written, closed, said: Object.fromEntries(written.checks.map((c) => [c.id, [c.result, c.message]])) };
}

describe("a portable journey", () => {
  it("passes when every part is so, and closes what it opened", async () => {
    const { fine, said, closed, written } = await run(async ({ done }) => {
      await done("one", true);
      await done("two", true);
      await done("three", true);
    });
    expect(said).toEqual({ "j/one": ["pass", ""], "j/two": ["pass", ""], "j/three": ["pass", ""] });
    expect(fine).toBe(true);
    expect(closed).toEqual(["page", "context", "site"]);
    expect([written.environment, written.api]).toEqual(["stand-in", { commit: "api" }]);
    expect(written.checks[0].files).toHaveLength(1);
  });

  it("says what is not so, and goes on", async () => {
    const { fine, said } = await run(async ({ done }) => {
      await done("one", false);
      await done("two", false, "seen: nothing");
      await done("three", true);
    });
    expect(said).toEqual({ "j/one": ["fail", "not so: one is so"], "j/two": ["fail", "seen: nothing"], "j/three": ["pass", ""] });
    expect(fine).toBe(false);
  });

  it("an error belongs to the next part, and the ones after it were not run", async () => {
    const { fine, said, closed } = await run(async ({ done, step }) => {
      await done("one", true);
      await step("Press it", async () => { throw new Error("no such button\nmore"); });
    });
    expect(said).toEqual({ "j/one": ["pass", ""], "j/two": ["error", "no such button"], "j/three": ["not-run", "the run stopped before this check"] });
    expect(fine).toBe(false);
    expect(closed).toEqual(["page", "context", "site"]);
  });

  it("a part the journey forgets is not passed over", async () => {
    const { fine, said } = await run(async ({ done }) => { await done("one", true); });
    expect(said["j/two"][0]).toBe("not-run");
    expect(fine).toBe(false);
  });

  it("what a place or a device cannot check is not run, with the reason, whatever the journey says", async () => {
    const { fine, said, written } = await run(async ({ done, can }) => {
      expect([can("one"), can("two"), can("three")]).toEqual([true, false, false]);
      await done("one", true);
      await done("two", true);
      await done("three", true);
    }, { environment: "staging", keyboard: false });
    expect(said).toEqual({ "j/one": ["pass", ""], "j/two": ["not-run", "only there"], "j/three": ["not-run", "this device has no keyboard with a Tab key"] });
    expect(fine).toBe(true);
    expect(written.isolation).toEqual([["alone", true, "seen"]]);
  });

  it("runs once for each variant, and an error in one leaves the others alone", async () => {
    let times = 0;
    const { said } = await run(async ({ done }) => {
      times += 1;
      if (times === 1) throw new Error("stopped");
      for (const { id } of parts) await done(id, true);
    }, { more: { variants: [{ id: "off", flags: {} }, { id: "on", flags: {} }] } });
    expect(Object.entries(said).map(([id, [result]]) => `${id} ${result}`).sort()).toEqual([
      "j/off/one error", "j/off/three not-run", "j/off/two not-run", "j/on/one pass", "j/on/three pass", "j/on/two pass",
    ]);
  });

  it("keeps every outside address a page asked for", async () => {
    const { written } = await run(async () => {}, { outside: ["https://b.example", "https://a.example", "https://b.example"] });
    expect(written.outside_addresses_asked_for).toEqual(["https://a.example", "https://b.example"]);
  });
});

describe("where it may run", () => {
  it("takes an address on this computer only", () => {
    expect(checkBaseUrl("http://localhost:48200/x")).toBe("http://localhost:48200");
    expect(checkBaseUrl("http://127.0.0.1:1")).toBe("http://127.0.0.1:1");
    for (const address of ["https://talk-motion.com", "http://localhost.talk-motion.com", "http://localhost@talk-motion.com", "http://10.0.0.5:48200", "file:///c:/x", "localhost:48200", ""]) {
      expect(() => checkBaseUrl(address), address).toThrow(/--base-url/);
    }
  });

  it("does not start in staging without accounts, the API's commit and the proof that it is isolated", async () => {
    await expect(staging({ baseUrl: "http://localhost:1", people: null })).rejects.toThrow("--people");
    const good = { person: async () => ({}), apiCommit: "a".repeat(40), isolation: [["no way out", true, "seen"]] };
    expect(checkPeople(good)).toEqual(good);
    expect(() => checkPeople({ ...good, person: undefined })).toThrow("must export");
    expect(() => checkPeople({ ...good, apiCommit: "latest" })).toThrow("must export");
    expect(() => checkPeople({ ...good, isolation: [] })).toThrow("must export");
    expect(() => checkPeople({ ...good, isolation: [...good.isolation, ["own database", false, "shared"]] })).toThrow("not isolated: own database");
  });
});

describe("the devices", () => {
  it("only a desktop browser counts as having a keyboard", () => {
    expect(Object.keys(TARGETS).filter(hasKeyboard)).toEqual(["chrome-desktop", "edge-desktop", "chrome-desktop-large-text", "webkit-desktop", "firefox-desktop"]);
  });

  it("an iPhone is named, and said not to be here", async () => {
    await expect(openTarget("iphone-safari")).rejects.toThrow("needs a Mac");
  });
});
