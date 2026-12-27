/* eslint-env node */
// The sign dictionary's answers for the browser journeys (Deaf-first WP17, WP18): one person, a few
// words, their own videos and recordings. A small stand-in for the API's rules; the real ones are
// tested with the API (test_sign_dictionary.py).
import fs from "node:fs";

// A drawn hand shape that moves, made for these tests with a browser's own recorder. Nobody is in it.
export const CLIP = new URL("./files/drawn-sign.mp4", import.meta.url);
export const CLIP_URL = "/api/v1/stand-in/drawn-sign.mp4";

const ASKED = {
  wording: "stand-in-1",
  statement: "I am the person in this video, and I am 18 or older.",
  items: [
    { key: "dictionary", text: "Show this video of me in the TalkMotion sign dictionary, to everyone who can open it, after a sign reviewer has checked it.", open: true },
    { key: "attribution", text: "Show my name beside this video.", open: true },
    { key: "training", text: "Use this video to train computer programs that recognise or make signs.", open: false },
  ],
};

/** `reviewer`: this person may check; `waiting` and `reports`: what is on the desk then. */
export function signDictionary({ reviewer = false, waiting = [], reports = [] } = {}) {
  const checked = { id: "r-1", video_url: CLIP_URL, credit: null, checked_at: "2026-12-20T10:00:00Z" };
  const words = [
    {
      id: "w-bank", word: "bank",
      meanings: [
        { id: "m-1", meaning: "where money is kept", variants: [
          { id: "v-1", name: "Usual", region: "", recordings: [checked] },
          { id: "v-2", name: "Older people", region: "South", recordings: [] },
        ] },
        { id: "m-2", meaning: "the side of a river", variants: [{ id: "v-3", name: "Usual", region: "", recordings: [] }] },
      ],
    },
    { id: "w-river", word: "river", meanings: [{ id: "m-3", meaning: "water that flows", variants: [{ id: "v-4", name: "Usual", region: "", recordings: [] }] }] },
  ];
  const state = {
    calls: [], // [method, path, body] of everything that changes something
    mine: [],
    waiting: [...waiting],
    reports: [...reports],
  };
  const place = (variantId) => {
    for (const w of words) for (const m of w.meanings) for (const v of m.variants) if (v.id === variantId) return { word: w.word, meaning: m.meaning, variant: v.name };
    return null;
  };
  const own = [{ id: 7, url: CLIP_URL, concept: "bank" }, { id: 8, url: CLIP_URL, concept: "river" }];

  state.handle = ({ method, path, query, body, json, empty, file }) => {
    if (path === "/stand-in/drawn-sign.mp4") return file(fs.readFileSync(CLIP), "video/mp4");
    if (path === "/dictionary/lookup") {
      const word = query.get("words");
      return json({ [word]: { videos: word === "tree" ? [{ url: CLIP_URL, concept: "tree" }] : [], fingerspell: word !== "tree" } });
    }
    if (!path.startsWith("/signs/")) return undefined;
    const [what, id, act] = path.split("/").slice(2);
    if (method !== "GET") state.calls.push([method, path, body]);
    if (what === "words" && !id) {
      const q = (query.get("q") || "").toLowerCase();
      const found = words.filter((w) => w.word.includes(q) || w.meanings.some((m) => m.meaning.includes(q)));
      const items = found.map((w) => ({
        id: w.id, word: w.word, meanings: w.meanings.map((m) => m.meaning),
        recordings: w.meanings.flatMap((m) => m.variants.flatMap((v) => v.recordings)).length,
      }));
      return json({ items, total: items.length, may_edit: reviewer, may_review: reviewer });
    }
    if (what === "words") {
      const word = words.find((w) => w.id === id);
      return word ? json(word) : json({ detail: "Not Found" }, 404);
    }
    if (what === "permissions") return json(ASKED);
    if (what === "videos") return json(own);
    if (what === "mine" && method === "GET") return json(state.mine);
    if (what === "mine" && !id) {
      const item = {
        id: `mine-${state.mine.length + 1}`, ...place(body.variant_id), video_url: CLIP_URL, version: 1, status: "draft",
        shown: false, permissions: body.permissions, note: "", updated_at: "2026-12-26T10:00:00Z",
      };
      state.mine.unshift(item);
      return json(item, 201);
    }
    if (what === "mine") {
      const item = state.mine.find((m) => m.id === id);
      if (act === "permission") item.permissions = { ...item.permissions, [body.permission]: body.granted };
      if (act === "submit") item.status = "in_review";
      if (act === "withdraw") Object.assign(item, { status: "withdrawn", video_url: null });
      item.shown = item.status === "approved" && item.permissions.dictionary;
      return json(item);
    }
    if (what === "review") return reviewer ? json({ waiting: state.waiting, waiting_count: state.waiting.length, reports: state.reports, report_count: state.reports.length }) : json({ detail: "Sign reviewers only" }, 403);
    if (what === "recordings" && act === "review") {
      state.waiting = state.waiting.filter((w) => w.id !== id);
      return empty();
    }
    if (what === "reports" && act === "close") state.reports = state.reports.filter((r) => r.id !== id);
    if (what === "reviewers") return json({ detail: "Platform admin only" }, 403);
    return empty(); // a report
  };
  /** The reviewer's decision, as if another person had made it. */
  state.approve = (id) => Object.assign(state.mine.find((m) => m.id === id), { status: "approved", shown: true });
  return state;
}
