/* eslint-env node */
// The community's answers for the browser journeys (Deaf-first WP22): one person, and two others who
// wrote something. A small stand-in for the API's rules; the real ones are tested with the API
// (test_community.py).
const RULES = [
  { key: "respect", text: "Be kind. No insults, threats or bullying." },
  { key: "hate", text: "No hate against people for who they are. That includes being Deaf or hearing, and how someone signs or speaks." },
  { key: "sexual", text: "No sexual content." },
  { key: "child_safety", text: "Nothing that puts a child at risk. This community is for people of 18 or older." },
  { key: "violence", text: "No violence, and nothing that encourages it." },
  { key: "private_info", text: "Do not share someone's private details, or a video of someone who did not agree to it." },
  { key: "spam", text: "No advertising, no scams, no asking for money." },
];
const AT = "2026-12-26T10:00:00Z";

/** `name`: the person has joined with it. `closed`: "rules" or "moderators". `moderator`: they may decide. */
export function community({ name = null, closed = null, moderator = false } = {}) {
  const sam = { id: "m-sam", name: "Sam" };
  const robin = { id: "m-robin", name: "Robin" };
  const post = (id, author, text, more = {}) => ({ id, parent_id: null, author, text, video_id: null, at: AT, hidden: null, hidden_rule: null, ...more });
  const state = {
    calls: [], // [method, path, body] of everything that changes something
    name,
    blocked: [],
    made: 0,
    posts: [
      post("p-robin", robin, "", { video_id: 401 }),
      post("p-sam", sam, "Good morning! Is there a Deaf coffee morning near the station?\nI am new here."),
      post("a-robin", robin, "Yes, on Saturdays at ten.", { parent_id: "p-sam" }),
    ],
    reports: [{ id: "r-1", reason: "respect", note: "This is about my sister.", at: AT, copy_text: "Good morning! Is there a Deaf coffee morning near the station?", copy_video_id: null }],
    recent: [],
  };
  const mine = (p) => p.author.id === "m-me";
  const seen = (p) => !state.blocked.some((b) => b.id === p.author.id) && (!p.hidden || mine(p));
  const shown = (p) => ({ ...p, mine: mine(p), answers: state.posts.filter((a) => a.parent_id === p.id && seen(a)).length });
  const me = () => ({
    name: state.name, must_agree_again: false, may_write: Boolean(state.name) && !closed, closed_because: closed, suspended: null, moderator,
    rules: RULES, rules_version: "stand-in-1", rules_agreed: closed !== "rules", blocked: state.blocked, reports: [],
  });

  state.handle = ({ method, path, body, json, empty }) => {
    const [what, id, act] = path.split("/").slice(2);
    if (method !== "GET") state.calls.push([method, path, body]);
    const no = () => json({ detail: "Not Found" }, 404);
    if (what === "me") {
      if (method === "PUT") state.name = body.name;
      if (method === "DELETE") {
        const gone = state.posts.filter(mine).map((p) => p.id);
        Object.assign(state, { name: null, blocked: [], posts: state.posts.filter((p) => !gone.includes(p.id) && !gone.includes(p.parent_id)) });
        return empty();
      }
      return json(me());
    }
    if (what === "desk" && !moderator) return json({ detail: "Moderators only" }, 403);
    if (what === "desk" && !id) {
      const about = shown(state.posts.find((p) => p.id === "p-sam"));
      const item = { about: "post", urgent: false, name: sam.name, suspended: null, decided_before: 0, post: about, reports: state.reports, people: 1, yours: false };
      return json({ items: state.reports.length ? [item] : [], more: false, recent: state.recent });
    }
    if (what === "desk") {
      const about = state.posts.find((p) => p.id === "p-sam");
      const undo = act !== undefined;
      Object.assign(about, undo ? { hidden: null, hidden_rule: null } : body.decision === "keep" ? {} : { hidden: "rule", hidden_rule: body.rule });
      state.recent = [
        { id: state.recent.length + 1, action: undo ? "show_again" : body.decision, name: sam.name, by: "Dana", rule: body.rule || null, days: body.days || null, note: body.note, at: AT, undo: !undo && body.decision === "hide" ? ["show_again"] : [] },
        ...state.recent.map((r) => ({ ...r, undo: undo ? [] : r.undo })),
      ];
      state.reports = [];
      return empty();
    }
    if (what === "moderators") return json({ detail: "Platform admin only" }, 403);
    if (!state.name) return json({ detail: "Join the community first" }, 403);
    if (what === "people" && act === "block") {
      state.blocked = method === "PUT" ? [...state.blocked, [sam, robin].find((p) => p.id === id)] : state.blocked.filter((b) => b.id !== id);
      return empty();
    }
    if (what !== "posts" || act === "report") return empty();
    if (method === "POST") {
      state.made += 1;
      const made = post(`mine-${state.made}`, { id: "m-me", name: state.name }, body.text, { video_id: body.video_id, parent_id: act === "answers" ? id : null });
      state.posts = made.parent_id ? [...state.posts, made] : [made, ...state.posts];
      return json(shown(made), 201);
    }
    if (method === "DELETE") {
      state.posts = state.posts.filter((p) => p.id !== id && p.parent_id !== id);
      return empty();
    }
    if (!id) return json({ posts: state.posts.filter((p) => !p.parent_id && seen(p)).map(shown), next: null });
    const one = state.posts.find((p) => p.id === id && !p.parent_id);
    if (!one || !seen(one)) return no();
    return json({ post: shown(one), answers: state.posts.filter((p) => p.parent_id === id && seen(p)).map(shown) });
  };
  return state;
}
