import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ index: ["hello_there"], calls: [], supported: true }));
vi.mock("../../../api/rpc", () => ({
  hasRpc: () => server.supported,
  sessionToken: () => "tok",
  rpc: vi.fn(async (name, args) => {
    server.calls.push(name);
    if (name === "getAvatarPoseIndex") return { concepts: server.index };
    if (name === "getAvatarPoses") {
      const word = args[1][0];
      return { items: [{ word, label: word, concept: word.replace(/ /g, "_"), frames: [{ lh: [], rh: [], pose: [] }, { lh: [], rh: [], pose: [] }], fps: 20, mirrored: false, fingerspelled: false }], missing: [] };
    }
    return null;
  }),
}));

import {
  conceptKey,
  fetchNewSigns,
  loadPoseBook,
  movesForGloss,
  movesFromBook,
  parsePoseFile,
  resetPoseBookForTests,
  sanitizeConcept,
} from "./avatarPoseBook";

const frame = (x) => ({ lh: [[x, 0, 0]], rh: [], pose: [] });
const pose = (fps = 25, mirrored = false) => ({ fps, mirrored, frames: [frame(0.1), frame(0.2)] });
const makeBook = () => ({
  poses: { hi: pose(), good_morning: pose(), play: pose(15, true), a: pose(), _b_: pose(), _c: pose(), t: pose(), o: pose() },
  extras: {},
});

beforeEach(() => {
  server.index = ["hello_there"];
  server.calls = [];
  server.supported = true;
  resetPoseBookForTests();
});

describe("looking words up like the server", () => {
  it("cleans a word the way sanitize_concept does", () => {
    expect(sanitizeConcept("  Good   Morning! ")).toBe("good morning");
    expect(sanitizeConcept("it's-a_test9")).toBe("it's-a_test9");
    expect(sanitizeConcept("???")).toBe("");
    expect(conceptKey("good morning")).toBe("good_morning");
  });

  it("gives a word its own movement, with the recorded sample flagged as mirrored", () => {
    const { items, missing } = movesFromBook(makeBook(), ["hi", "Good Morning", "play"]);
    expect(missing).toEqual([]);
    expect(items.map((i) => [i.word, i.label, i.concept, i.fingerspelled, i.mirrored, i.fps])).toEqual([
      ["hi", "hi", "hi", false, false, 25],
      ["Good Morning", "Good Morning", "good_morning", false, false, 25],
      ["play", "play", "play", false, true, 15],
    ]);
  });

  it("fingerspells a word it has no movement for, trying the letter keys x, _x_ and _x", () => {
    const { items, missing } = movesFromBook(makeBook(), ["abc"]);
    expect(items.map((i) => [i.label, i.concept, i.fingerspelled])).toEqual([
      ["a (abc)", "a", true],
      ["b (abc)", "_b_", true],
      ["c (abc)", "_c", true],
    ]);
    expect(missing).toEqual([]);
  });

  it("signs the letters it has and reports a word with a missing letter", () => {
    const { items, missing } = movesFromBook(makeBook(), ["tox", "!!", "  "]);
    expect(items.map((i) => i.label)).toEqual(["t (tox)", "o (tox)"]);
    expect(missing).toEqual(["tox", "!!"]);
  });
});

describe("the pose file", () => {
  const gz = (obj) => zlib.gzipSync(Buffer.from(JSON.stringify(obj)));
  const gunzip = async (bytes) => zlib.gunzipSync(Buffer.from(bytes)).toString("utf8");

  it("signs two or three words the avatar has as one phrase sign as one", () => {
    const book = makeBook();
    book.poses.solar_system = pose(20);
    const { items, missing } = movesFromBook(book, ["hi", "Solar", "system", "to"]);
    expect(items.map((i) => i.label)).toEqual(["hi", "Solar system", "t (to)", "o (to)"]);
    expect(items[1]).toMatchObject({ concept: "solar_system", fingerspelled: false, fps: 20 });
    expect(missing).toEqual([]);
  });

  it("reads gzip, and plain JSON when the server already unpacked it", async () => {
    const data = { version: 1, poses: { hi: pose() } };
    expect(Object.keys((await parsePoseFile(gz(data), gunzip)).poses)).toEqual(["hi"]);
    expect(Object.keys((await parsePoseFile(Buffer.from(JSON.stringify(data)), gunzip)).poses)).toEqual(["hi"]);
    await expect(parsePoseFile(Buffer.from('{"nope":1}'), gunzip)).rejects.toThrow(/not valid/);
  });

  it("is downloaded once and kept, and is null when it can't be downloaded", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, arrayBuffer: async () => gz({ version: 1, poses: { hi: pose() } }) }));
    const [a, b] = await Promise.all([loadPoseBook({ fetchImpl, gunzip }), loadPoseBook({ fetchImpl, gunzip })]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    resetPoseBookForTests();
    expect(await loadPoseBook({ fetchImpl: async () => ({ ok: false, status: 404 }), gunzip })).toBeNull();
  });

  it("matches the server for a real caption: the same 33 signs and 324 frames as getConceptPoses gave", async () => {
    const file = path.join(__dirname, "../../../../public/avatar/poses-v1.json.gz");
    const book = { ...(await parsePoseFile(fs.readFileSync(file), gunzip)), extras: {} };
    expect(Object.keys(book.poses).length).toBeGreaterThan(280);
    expect(book.poses.play.mirrored).toBe(true);
    const { items, missing } = movesFromBook(book, "you ever spend time dig ground you certainly meet them too".split(" "));
    expect(items).toHaveLength(33);
    expect(items.reduce((n, i) => n + i.frames.length, 0)).toBe(324);
    expect(Array.isArray(missing)).toBe(true);
    expect(items.some((i) => i.fingerspelled)).toBe(true);
  });
});

describe("signs added after the file was made", () => {
  it("fetches only the signs the server has and the file lacks, once", async () => {
    const book = makeBook();
    await fetchNewSigns(book, ["hi", "hello there", "zzz unknown"]);
    expect(server.calls).toEqual(["getAvatarPoseIndex", "getAvatarPoses"]);
    expect(book.extras.hello_there.fps).toBe(20);
    expect(movesFromBook(book, ["hello there"]).items[0]).toMatchObject({ concept: "hello_there", fingerspelled: false });
    server.calls = [];
    await fetchNewSigns(book, ["hello there"]);
    expect(server.calls).toEqual([]); // already in hand
  });

  it("fetches a new phrase sign the server has", async () => {
    server.index = ["solar_system"];
    const book = makeBook();
    await fetchNewSigns(book, ["the", "solar", "system"]);
    expect(Object.keys(book.extras)).toEqual(["solar_system"]);
    expect(movesFromBook(book, ["solar", "system"]).items.map((i) => i.label)).toEqual(["solar system"]);
  });

  it("downloads no sign when the file has every word, and survives a server without the index", async () => {
    await fetchNewSigns(makeBook(), ["good morning"]);
    expect(server.calls).toEqual([]);
    // words in a row might be a new phrase sign: only the (once-a-page) index is asked
    await fetchNewSigns(makeBook(), ["hi", "good morning"]);
    await fetchNewSigns(makeBook(), ["hi", "play"]);
    expect(server.calls).toEqual(["getAvatarPoseIndex"]);
    server.supported = false;
    await expect(fetchNewSigns(makeBook(), ["brand new"])).resolves.toBeUndefined();
  });
});

describe("movesForGloss", () => {
  it("uses the file, asks the server only when the file can't be loaded, and signs nothing for no gloss", async () => {
    const book = makeBook();
    expect(await movesForGloss(["hi"], { loadBook: async () => book })).toHaveLength(1);
    expect(await movesForGloss([], { loadBook: async () => book })).toEqual([]);
    const askServer = vi.fn(async () => [{ word: "x" }]);
    expect(await movesForGloss(["hi"], { loadBook: async () => null, askServer })).toEqual([{ word: "x" }]);
    await expect(movesForGloss(["hi"], { loadBook: async () => null })).rejects.toThrow(/couldn't be loaded/);
  });
});
