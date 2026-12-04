import zlib from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../api/rpc", () => ({ hasRpc: () => false, sessionToken: () => "tok", rpc: vi.fn() }));

import {
  DEFAULT_SIGN_SET,
  applySignSet,
  isExperimentalSet,
  loadSetIndex,
  neededKeys,
  prepareSignSet,
  resetSignSetsForTests,
  setSign,
} from "./signSets";

const gunzip = async (bytes) => zlib.gunzipSync(Buffer.from(bytes)).toString("utf8");
const gz = (obj) => {
  const b = zlib.gzipSync(Buffer.from(JSON.stringify(obj)));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const frames = (x, n = 3) => Array.from({ length: n }, () => ({ lh: [[x, 0, 0]], rh: [], pose: [] }));
const res = (body, ok = true) => ({
  ok,
  status: ok ? 200 : 404,
  json: async () => body,
  arrayBuffer: async () => body,
});

function fakeFetch(files) {
  const calls = [];
  const fetchImpl = vi.fn(async (url) => {
    calls.push(url);
    return url in files ? res(files[url]) : res(null, false);
  });
  return { fetchImpl, calls };
}

beforeEach(() => resetSignSetsForTests());

describe("sign sets", () => {
  it("knows which sets are experimental", () => {
    expect(DEFAULT_SIGN_SET).toBe("talkmotion");
    expect(isExperimentalSet("talkmotion")).toBe(false);
    expect(isExperimentalSet("motion-capture")).toBe(true);
    expect(isExperimentalSet("phone")).toBe(true);
    expect(isExperimentalSet("nope")).toBe(false);
  });

  it("lists every word and letter a gloss may need", () => {
    expect(neededKeys(["Good morning", "UK2"])).toEqual(["good_morning", "g", "o", "d", "m", "r", "n", "i", "uk2", "u", "k", "2"]);
  });

  it("loads only the signs the set has, once", async () => {
    const { fetchImpl, calls } = fakeFetch({
      "/avatar/sets/motion-capture/index.json": { signs: ["apple", "a", "p"] },
      "/avatar/sets/motion-capture/apple.json.gz": gz({ fps: 20, mirrored: false, frames: frames(0.5) }),
      "/avatar/sets/motion-capture/a.json.gz": gz({ fps: 20, frames: frames(0.1) }),
      "/avatar/sets/motion-capture/p.json.gz": gz({ fps: 20, frames: [] }),
    });
    await prepareSignSet("motion-capture", ["apple"], { fetchImpl, gunzip });
    expect(setSign("motion-capture", "apple")).toMatchObject({ fps: 20, mirrored: false });
    expect(setSign("motion-capture", "a").frames).toHaveLength(3);
    expect(setSign("motion-capture", "p")).toBeNull(); // empty file: not used
    expect(setSign("motion-capture", "l")).toBeUndefined(); // not in the set: never fetched
    const before = calls.length;
    await prepareSignSet("motion-capture", ["apple"], { fetchImpl, gunzip });
    expect(calls.length).toBe(before);
  });

  it("fetches a sign two captions share only once, even at the same time", async () => {
    const { fetchImpl, calls } = fakeFetch({
      "/avatar/sets/phone/index.json": { signs: ["a", "b"] },
      "/avatar/sets/phone/a.json.gz": gz({ fps: 30, frames: frames(0.1) }),
      "/avatar/sets/phone/b.json.gz": gz({ fps: 30, frames: frames(0.2) }),
    });
    await Promise.all([prepareSignSet("phone", ["ab"], { fetchImpl, gunzip }), prepareSignSet("phone", ["ba"], { fetchImpl, gunzip })]);
    expect(calls.filter((u) => u.endsWith(".json.gz")).sort()).toEqual(["/avatar/sets/phone/a.json.gz", "/avatar/sets/phone/b.json.gz"]);
    expect(setSign("phone", "a").fps).toBe(30);
    expect(setSign("phone", "b").fps).toBe(30);
  });

  it("does nothing for the default set, and survives a missing index", async () => {
    const { fetchImpl, calls } = fakeFetch({});
    await prepareSignSet("talkmotion", ["hi"], { fetchImpl, gunzip });
    expect(calls).toEqual([]);
    expect(await loadSetIndex("phone", { fetchImpl })).toEqual(new Set());
  });

  it("swaps in a whole word, or the set's letters, and keeps the rest", () => {
    const tm = (word, concept, fingerspelled = false) => ({ word, label: word, concept, frames: frames(0), fps: 15, mirrored: true, fingerspelled });
    const items = [
      tm("hello", "hello"),
      tm("cat", "c", true),
      tm("cat", "_a_", true),
      tm("cat", "_t", true),
      tm("go", "g", true),
      tm("go", "_o", true),
      tm("dog", "dog"),
    ];
    const set = { cat: { fps: 20, mirrored: false, frames: frames(0.9) }, o: { fps: 30, mirrored: false, frames: frames(0.4) }, hello: null };
    const out = applySignSet(items, "phone", (k) => set[k]);
    expect(out.map((i) => [i.word, i.concept, i.source || "tm", i.fingerspelled])).toEqual([
      ["hello", "hello", "tm", false],
      ["cat", "cat", "phone", false],
      ["go", "g", "tm", true],
      ["go", "_o", "phone", true],
      ["dog", "dog", "tm", false],
    ]);
    expect(out[1].fps).toBe(20);
    expect(out[3].fps).toBe(30);
    expect(applySignSet(items, "talkmotion", (k) => set[k])).toBe(items);
  });
});
