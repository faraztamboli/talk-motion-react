import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DESTINATIONS, FEATURES, availableFeatures, featureById, featureForms } from "./features";
import { normalize, searchFeatures } from "./match";

const ALL_ON = { conversation_v2: true, sign_board: true, legacy_models_visible: true, has_locations: true, platform_admin: true, theme_choice: true };
const routes = readFileSync(join(__dirname, "..", "..", "routes", "AppRoutes.jsx"), "utf8");

function routeExists(route) {
  const path = route.split(/[?#]/)[0];
  if (routes.includes(`path="${path}"`)) return true;
  // nested: <Route path="/conversation"> ... <Route path="speaking">
  const cut = path.lastIndexOf("/");
  return cut > 0 && routes.includes(`path="${path.slice(0, cut)}"`) && routes.includes(`path="${path.slice(cut + 1)}"`);
}

describe("feature registry", () => {
  it("describes every feature completely, with unique ids", () => {
    const ids = new Set();
    const destinations = new Set(DESTINATIONS.map((d) => d.id));
    for (const f of FEATURES) {
      expect(ids.has(f.id), f.id).toBe(false);
      ids.add(f.id);
      expect(f.name && f.description && f.route && f.icon, f.id).toBeTruthy();
      expect(destinations.has(f.destination), `${f.id} destination`).toBe(true);
      expect(["feature", "setting", "help"]).toContain(f.kind);
      expect(Array.isArray(f.synonyms) && Array.isArray(f.intents), f.id).toBe(true);
    }
  });

  it("only points at pages that exist", () => {
    const missing = [...FEATURES.flatMap(featureForms).map((f) => f.route), ...DESTINATIONS.map((d) => d.route)].filter((r) => !routeExists(r));
    expect(missing).toEqual([]);
  });

  it("describes every variant as completely as the feature it replaces", () => {
    const destinations = new Set(DESTINATIONS.map((d) => d.id));
    for (const f of FEATURES.filter((x) => x.variants)) {
      for (const [i, form] of featureForms(f).slice(1).entries()) {
        expect(f.variants[i].flag, `${f.id} variant ${i} flag`).toBeTruthy();
        expect(form.id).toBe(f.id);
        expect(form.name && form.description && form.route && form.icon, f.id).toBeTruthy();
        expect(destinations.has(form.destination), `${f.id} variant destination`).toBe(true);
      }
    }
  });

  it("gives the caption size as the conversation's control, or as the setting once settings are released (Journey K)", () => {
    const find = (flags) => availableFeatures(flags).find((f) => f.id === "caption-size");
    const inConversation = find(ALL_ON);
    expect(inConversation.route).toBe("/conversation");
    expect(inConversation.hint).toMatch(/Text size at the top/);
    const setting = find({ ...ALL_ON, preferences: true });
    expect(setting).toMatchObject({ id: "caption-size", name: "Caption size", route: "/me/accessibility#caption-size", destination: "me" });
    expect(setting.hint).toBeUndefined();
    // The same object each time, so lists and the search index do not churn.
    expect(find({ ...ALL_ON, preferences: true })).toBe(setting);
    expect(featureById("caption-size")).toBe(inConversation);
    expect(featureById("caption-size", { preferences: true })).toBe(setting);
    // Safe as a map callback: an index is not a set of flags.
    expect(["caption-size"].map(featureById)[0]).toBe(inConversation);
    // The conversation must be available too: the setting never appears without it.
    expect(find({ preferences: true })).toBeUndefined();
  });

  it("hides features whose flag is off (TM-INV-014)", () => {
    const ids = availableFeatures({}).map((f) => f.id);
    expect(ids).not.toContain("conversation");
    expect(ids).not.toContain("site-analytics");
    expect(ids).toContain("translate");
    const everything = { ...ALL_ON, preferences: true, destinations: true, show_text: true, phrase_board: true, communication_pass: true, history_privacy: true, sign_dictionary: true, games: true, community: true };
    expect(availableFeatures(everything)).toHaveLength(FEATURES.length);
    // WP20: the games, and the words for them, only with their flag
    expect(availableFeatures({ ...everything, games: false }).map((f) => f.id)).not.toContain("games");
    expect(searchFeatures("practice fingerspelling", everything)[0].feature.id).toBe("games");
    // WP22: the community only with its flag
    expect(availableFeatures({ ...everything, community: false }).map((f) => f.id)).not.toContain("community-posts");
    expect(searchFeatures("write a post", everything)[0].feature.id).toBe("community-posts");
    expect(searchFeatures("block a person", everything)[0].feature.id).toBe("community-posts");
    expect(searchFeatures("guess the sign", everything)[0].feature.id).toBe("games");
    expect(searchFeatures("Learn the sign for coffee", everything)[0].feature.id).toBe("learn");
    // WP13: the privacy page, and the words for searching and bookmarking past conversations,
    // are offered only with their flag.
    const before = availableFeatures({ ...everything, history_privacy: false });
    expect(before.map((f) => f.id)).not.toContain("privacy");
    expect(before.find((f) => f.id === "conversation-history").synonyms).not.toContain("bookmarks");
    expect(searchFeatures("delete my account", { ...everything, history_privacy: false }).map((r) => r.feature.id)).not.toContain("privacy");
    const after = availableFeatures(everything);
    expect(after.find((f) => f.id === "privacy")).toMatchObject({ route: "/me/privacy", destination: "me" });
    expect(after.find((f) => f.id === "conversation-history").synonyms).toContain("bookmarks");
    expect(searchFeatures("delete my account", everything)[0].feature.id).toBe("privacy");
    expect(searchFeatures("download my data", everything)[0].feature.id).toBe("privacy");
    expect(searchFeatures("how long are my conversations kept", everything)[0].feature.id).toBe("privacy");
    expect(searchFeatures("search my conversations", everything)[0].feature.id).toBe("conversation-history");
    // WP14: the page is "Understand a document", and search knows "pdf" and "pages", only with
    // its flag. The address is the same either way.
    const letter = (flags) => availableFeatures(flags).find((f) => f.id === "explain");
    expect(letter(everything)).toMatchObject({ name: "Understand a letter or form", route: "/explain" });
    expect(letter(everything).synonyms).not.toContain("pdf");
    const withCheck = { ...everything, document_check: true };
    expect(letter(withCheck)).toMatchObject({ name: "Understand a document", route: "/explain", destination: "communicate", flag: "conversation_v2" });
    expect(letter(withCheck).home).toMatchObject({ order: 3, label: "Understand a document" });
    expect(searchFeatures("explain this pdf", withCheck)[0].feature.id).toBe("explain");
    expect(letter({ document_check: true })).toBeUndefined(); // never without the page's own flag
    // WP9: the phrase board's page is offered only with its own flag
    expect(availableFeatures({ ...ALL_ON, preferences: true, destinations: true, show_text: true }).map((f) => f.id)).not.toContain("phrase-board");
    expect(availableFeatures({ phrase_board: true }).map((f) => f.id)).toContain("phrase-board");
    // WP8: Show text is offered only with its own flag
    expect(availableFeatures({ ...ALL_ON, preferences: true, destinations: true }).map((f) => f.id)).not.toContain("show-text");
    expect(availableFeatures({ show_text: true }).map((f) => f.id)).toContain("show-text");
    expect(availableFeatures(ALL_ON).map((f) => f.id)).not.toContain("accessibility");
    expect(availableFeatures(ALL_ON).map((f) => f.id)).not.toContain("home-setup"); // WP5-5, destinations
  });
});

describe("launcher search", () => {
  // The owner's examples (2026-12-13, section 6) and where each must land first.
  const EXAMPLES = [
    ["Someone is talking to me", "conversation"],
    ["Make captions bigger", "caption-size"],
    ["My phone needs to speak", "speaking-for-me"],
    ["I need an interpreter", "interpreter"],
    ["Understand this letter", "explain"],
    ["Learn the sign for coffee", "learn"],
    ["Find a signed video", "find-videos"],
    ["Join a classroom", "join-classroom"],
    ["Find my saved phrases", "saved-phrases"],
    // more ways people say it
    ["I can't hear them", "conversation"],
    ["captions", "conversation"],
    ["bigger text", "caption-size"],
    ["interpreter", "interpreter"],
    ["photo of a bill", "explain"],
    ["password", "account"],
    ["translate", "translate"],
    ["class code", "join-classroom"],
    ["make a video", "make-video"],
    ["past conversations", "conversation-history"],
  ];

  it.each(EXAMPLES)("%s -> %s", (query, id) => {
    const [first] = searchFeatures(query, ALL_ON);
    expect(first?.feature.id).toBe(id);
  });

  it("keeps unrelated features out of a confident answer", () => {
    const ids = searchFeatures("Someone is talking to me", ALL_ON).map((r) => r.feature.id);
    expect(ids[0]).toBe("conversation");
    expect(ids).not.toContain("contact");
  });

  it("finds a feature while its name is still being typed", () => {
    expect(searchFeatures("interp", ALL_ON)[0].feature.id).toBe("interpreter");
    expect(searchFeatures("classr", ALL_ON)[0].feature.id).toBe("classrooms");
  });

  describe("with saved preferences on (WP3)", () => {
    const PREFS_ON = { ...ALL_ON, preferences: true };
    it.each([
      ["make the text bigger", "accessibility"],
      ["high contrast", "accessibility"],
      ["dark mode", "accessibility"],
      ["make the signer bigger", "accessibility"],
      ["keep messages on screen", "accessibility"],
      ["accessibility", "accessibility"],
    ])("%s -> %s", (query, id) => {
      expect(searchFeatures(query, PREFS_ON)[0]?.feature.id).toBe(id);
    });
    it("opens the caption-size setting for captions (Journey K)", () => {
      const [first] = searchFeatures("Make captions bigger", PREFS_ON);
      expect(first.feature.id).toBe("caption-size");
      expect(first.feature.route).toBe("/me/accessibility#caption-size");
    });
    it("still offers the settings page for captions", () => {
      const ids = searchFeatures("Make captions bigger", PREFS_ON).slice(0, 3).map((r) => r.feature.id);
      expect(ids).toContain("accessibility");
    });
  });

  describe("with Show text on (WP8)", () => {
    const SHOW_ON = { ...ALL_ON, show_text: true };
    it.each([
      ["show my words to someone", "show-text"],
      ["show text", "show-text"],
      ["hold up my phone", "show-text"],
      ["type and show", "show-text"],
      ["big letters", "show-text"],
    ])("%s -> %s", (query, id) => {
      expect(searchFeatures(query, SHOW_ON)[0]?.feature.id).toBe(id);
    });
    it.each(EXAMPLES)("%s still -> %s", (query, id) => {
      expect(searchFeatures(query, SHOW_ON)[0]?.feature.id).toBe(id);
    });
    it("is not offered while its flag is off", () => {
      for (const query of ["show text", "show my words to someone", "big letters"]) {
        expect(searchFeatures(query, ALL_ON).map((r) => r.feature.id)).not.toContain("show-text");
      }
    });
  });

  describe("with the phrase board on (WP9)", () => {
    const BOARD_ON = { ...ALL_ON, show_text: true, phrase_board: true };
    it.each([
      ["open my phrase board", "phrase-board"],
      ["phrase board", "phrase-board"],
      ["show a phrase to someone", "phrase-board"],
      ["quick requests", "phrase-board"],
    ])("%s -> %s", (query, id) => {
      expect(searchFeatures(query, BOARD_ON)[0]?.feature.id).toBe(id);
    });
    it.each([
      ...EXAMPLES,
      ["show my words to someone", "show-text"],
      ["show text", "show-text"],
      ["big letters", "show-text"],
    ])("%s still -> %s", (query, id) => {
      expect(searchFeatures(query, BOARD_ON)[0]?.feature.id).toBe(id);
    });
    it("is not offered while its flag is off", () => {
      for (const query of ["phrase board", "open my phrase board", "quick requests"]) {
        expect(searchFeatures(query, { ...ALL_ON, show_text: true }).map((r) => r.feature.id)).not.toContain("phrase-board");
      }
    });
  });

  it("never offers what the person cannot open", () => {
    const flags = { conversation_v2: false };
    for (const [query] of EXAMPLES) {
      for (const { feature } of searchFeatures(query, flags)) expect(feature.flag ? flags[feature.flag] : true).toBeTruthy();
    }
    expect(searchFeatures("Someone is talking to me", flags).map((r) => r.feature.id)).not.toContain("conversation");
  });

  it("gives the same answer every time, and nothing for nothing", () => {
    const a = searchFeatures("video", ALL_ON).map((r) => r.feature.id);
    const b = searchFeatures("video", ALL_ON).map((r) => r.feature.id);
    expect(a).toEqual(b);
    expect(searchFeatures("   ", ALL_ON)).toEqual([]);
    expect(searchFeatures("zzzz qqqq", ALL_ON)).toEqual([]);
  });

  it("finds Screen colours for dark mode only while themes are released (P3-12)", () => {
    expect(searchFeatures("dark mode", ALL_ON)[0].feature.id).toBe("screen-colours");
    expect(searchFeatures("turn on dark mode", ALL_ON)[0].feature.id).toBe("screen-colours");
    const off = { ...ALL_ON, theme_choice: false };
    expect(searchFeatures("dark mode", off).map((r) => r.feature.id)).not.toContain("screen-colours");
    // ...and nothing unrelated instead: "mode" is the start of "model", not a match for Sign models.
    expect(searchFeatures("dark mode", off)).toEqual([]);
    expect(searchFeatures("turn on dark mode", off).map((r) => r.feature.id)).not.toContain("models");
    // A word still being typed keeps finding the start of a name.
    expect(searchFeatures("mod", ALL_ON).map((r) => r.feature.id)).toContain("models");
    // ...also when that word is, on its own, a whole word of a hidden feature: typing "model"
    // passes through "mode", and Sign models must not vanish and come back (reviewer, 2026-12-17).
    for (const typed of ["mo", "mod", "mode", "model"]) {
      expect(searchFeatures(typed, off).map((r) => r.feature.id)).toContain("models");
    }
    // A finished "mode" (followed by a space) is that whole word.
    expect(searchFeatures("dark mode ", off)).toEqual([]);
  });

  it("answers nothing for things TalkMotion does not do (Journey K uses the same three)", () => {
    for (const query of ["order a pizza", "book a flight to paris", "call an ambulance for me"]) {
      expect(searchFeatures(query, { ...ALL_ON, preferences: true, destinations: true }).map((r) => r.feature.id), query).toEqual([]);
    }
  });

  it("normalizes punctuation and apostrophes", () => {
    expect(normalize("I can’t HEAR them!!")).toBe("i cant hear them");
  });
});
