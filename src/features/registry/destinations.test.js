import { describe, expect, it } from "vitest";
import { DESTINATIONS, FEATURES, availableFeatures, destinationForPath, homeTasks, navFeatures } from "./features";
import { buildDestinationItems, buildSidebarItems, sidebarKeys } from "../../data/sidebarNav";
import { HOME_TASKS } from "../home/tasks";

const FLAG_SETS = [
  {},
  { conversation_v2: true },
  { legacy_models_visible: true },
  { sign_board: true, has_locations: true },
  { platform_admin: true, has_locations: true },
  { conversation_v2: true, legacy_models_visible: true, sign_board: true, has_locations: true, platform_admin: true },
];

describe("destinations", () => {
  it("are the five, in order, each with its own page", () => {
    expect(DESTINATIONS.map((d) => d.id)).toEqual(["home", "communicate", "learn", "community", "me"]);
    expect(new Set(DESTINATIONS.map((d) => d.route)).size).toBe(5);
  });

  it("each always holds something, whatever the flags", () => {
    for (const d of DESTINATIONS.filter((x) => x.id !== "home")) {
      expect(availableFeatures({}).some((f) => f.destination === d.id), d.id).toBe(true);
    }
  });

  it("place every page in the right destination", () => {
    const cases = [
      ["/", "home"],
      ["/dashboard", "home"],
      ["/communicate", "communicate"],
      ["/conversation", "communicate"],
      ["/conversation/abc123", "communicate"],
      ["/conversation/history", "communicate"],
      ["/explain", "communicate"],
      ["/converter", "communicate"],
      ["/learning", "learn"],
      ["/learn", "learn"],
      ["/classrooms/find", "learn"],
      ["/classroom/18", "learn"],
      ["/courses/47", "learn"],
      ["/community", "community"],
      ["/video-subtitles/library/400", "community"],
      ["/video-subtitles/designer", "community"],
      ["/signs-to-record", "community"],
      ["/store/models/3", "community"],
      ["/me", "me"],
      ["/profile", "me"],
      ["/profile/someone", "me"],
      ["/models/42/train", "me"],
      ["/store/cart", "me"],
      ["/locations", "me"],
      ["/admin/analytics", "me"],
      ["/join", null],
      ["/signup", null],
      ["/learning-nothing", null],
    ];
    for (const [path, expected] of cases) expect(destinationForPath(path), path).toBe(expected);
  });
});

describe("menus read the registry", () => {
  it("the destination menu lists exactly the menu features this person can open (TM-INV-014)", () => {
    for (const flags of FLAG_SETS) {
      const keys = sidebarKeys(buildDestinationItems(flags));
      const expected = [
        ...DESTINATIONS.map((d) => d.route),
        ...navFeatures(flags).map((f) => f.route),
      ];
      expect([...keys].sort(), JSON.stringify(flags)).toEqual([...expected].sort());
      expect(new Set(keys).size, "no item twice").toBe(keys.length);
    }
  });

  it("the classic menu (flag off) only links to registry features under the same flags", () => {
    for (const flags of FLAG_SETS) {
      const open = new Set(["/dashboard", ...availableFeatures(flags).map((f) => f.route)]);
      for (const key of sidebarKeys(buildSidebarItems(flags))) expect(open.has(key), `${key} ${JSON.stringify(flags)}`).toBe(true);
    }
  });

  it("every registry menu feature is in the classic menu too, so turning the flag on hides nothing", () => {
    const every = FLAG_SETS[FLAG_SETS.length - 1];
    const classic = new Set(sidebarKeys(buildSidebarItems(every)));
    const extra = navFeatures(every).map((f) => f.route).filter((r) => !classic.has(r));
    // The destination menu adds these two (before, the user menu and the More sheet had them).
    expect(extra.sort()).toEqual(["/profile", "/store/cart"]);
  });
});

describe("Home cards come from the registry", () => {
  it("unchanged: same cards, words, order and colours as before the move", () => {
    expect(HOME_TASKS.map((t) => [t.key, t.path, t.label, t.color])).toEqual([
      ["talk", "/conversation", "Talk with someone", "#1677ff"],
      ["translate", "/converter", "Translate signs and speech", "#fa8c16"],
      ["explain", "/explain", "Understand a letter or form", "#2f54eb"],
      ["make-video", "/video-subtitles/designer", "Make a captioned video", "#eb2f96"],
      ["videos", "/video-subtitles/mylibrary", "Watch my videos", "#722ed1"],
      ["classrooms", "/classrooms", "Go to my classrooms", "#52c41a"],
      ["courses", "/courses", "Open my courses", "#13a8a8"],
      ["learn", "/learn", "Learn to sign with your family", "#f5222d"],
      ["models", "/models", "Teach the app a new sign", "#d46b08"],
    ]);
  });

  it("follow the flags", () => {
    expect(homeTasks({}).map((t) => t.key)).toEqual(["translate", "make-video", "videos", "classrooms", "courses"]);
    for (const task of HOME_TASKS) {
      const feature = FEATURES.find((f) => f.route === task.path && f.home);
      expect(feature.flag || null, task.key).toBe(task.flag || null);
    }
  });
});
