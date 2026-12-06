import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { accountFlags, buildSidebarItems, collapsedSidebarItems, selectedSidebarKey, sidebarKeys, withCounts } from "./sidebarNav";
import { buildUserMenu } from "./userMenuList";
import { noAuthLayoutPages } from "../config/layoutConfig";
import { HOME_TASKS } from "../features/home/tasks";

const MODEL_KEYS = ["/models", "/models?show=trainable", "/store/models"];

describe("sidebar", () => {
  it("is flat: sections hold links, never nested menus", () => {
    const items = buildSidebarItems({ legacy_models_visible: true, conversation_v2: true });
    for (const entry of items) {
      for (const child of entry.children || []) expect(child.children).toBeUndefined();
    }
    expect(items.every((entry) => !("flag" in entry))).toBe(true);
  });

  it("shows sign models when v1 models are visible", () => {
    const keys = sidebarKeys(buildSidebarItems({ legacy_models_visible: true }));
    expect(keys).toEqual(expect.arrayContaining(MODEL_KEYS));
  });

  it("hides sign models, but keeps videos, teaching and the translator", () => {
    const keys = sidebarKeys(buildSidebarItems({ legacy_models_visible: false }));
    for (const key of MODEL_KEYS) expect(keys).not.toContain(key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "/dashboard",
        "/converter",
        "/video-subtitles/mylibrary",
        "/video-subtitles/designer",
        "/classrooms",
        "/courses",
        "/classrooms/find",
        "/video-subtitles/library",
      ])
    );
    const built = buildSidebarItems({ legacy_models_visible: false });
    expect(built.find((entry) => entry.key === "g-models")).toBeUndefined();
  });

  it("always ends with Get help, even with every flag off", () => {
    const keys = sidebarKeys(buildSidebarItems({}));
    expect(keys[keys.length - 1]).toBe("/contact-us");
  });

  it("adds Talk with someone when conversation_v2 is on", () => {
    expect(sidebarKeys(buildSidebarItems({ conversation_v2: false }))).not.toContain("/conversation");
    expect(sidebarKeys(buildSidebarItems({ conversation_v2: true }))).toEqual(
      expect.arrayContaining(["/conversation", "/conversation/history"])
    );
  });

  it("shows Locations to venue staff and Site analytics to platform admins only", () => {
    const staff = accountFlags({ orgs: [{ kind: "personal" }, { kind: "venue" }], is_platform_admin: false });
    expect(staff).toEqual({ has_locations: true, platform_admin: false });
    const staffKeys = sidebarKeys(buildSidebarItems(staff));
    expect(staffKeys).toContain("/locations");
    expect(staffKeys).not.toContain("/admin/analytics");

    const personal = sidebarKeys(buildSidebarItems(accountFlags({ orgs: [{ kind: "personal" }] })));
    expect(personal).not.toContain("/locations");
    expect(personal.some((k) => k.startsWith("/admin"))).toBe(false);

    const admin = sidebarKeys(buildSidebarItems(accountFlags({ orgs: [], is_platform_admin: true })));
    expect(admin).toEqual(expect.arrayContaining(["/locations", "/admin/analytics"]));
  });
});

describe("collapsed sidebar", () => {
  it("swaps section names for dividers and keeps every link", () => {
    const built = buildSidebarItems({ legacy_models_visible: true, conversation_v2: true });
    const flat = collapsedSidebarItems(built);
    expect(flat.some((e) => e.type === "group")).toBe(false);
    expect(flat.filter((e) => e.type !== "divider").map((e) => e.key)).toEqual(sidebarKeys(built));
  });
});

describe("selectedSidebarKey", () => {
  const built = buildSidebarItems({ legacy_models_visible: true, conversation_v2: true });

  it("highlights the page you are on", () => {
    expect(selectedSidebarKey(built, "/classrooms")).toBe("/classrooms");
    expect(selectedSidebarKey(built, "/")).toBe("/dashboard");
  });

  it("keeps a section lit on its sub-pages, choosing the most specific match", () => {
    expect(selectedSidebarKey(built, "/models/42/train")).toBe("/models");
    expect(selectedSidebarKey(built, "/conversation/history")).toBe("/conversation/history");
    expect(selectedSidebarKey(built, "/conversation/abc")).toBe("/conversation");
    expect(selectedSidebarKey(built, "/video-subtitles/library/7")).toBe("/video-subtitles/library");
  });

  it("tells the two model lists apart by their query", () => {
    expect(selectedSidebarKey(built, "/models", "?show=trainable")).toBe("/models?show=trainable");
    expect(selectedSidebarKey(built, "/models", "")).toBe("/models");
  });

  it("keeps My classrooms lit inside a classroom and on its sub-pages", () => {
    expect(selectedSidebarKey(built, "/classroom/12")).toBe("/classrooms");
    expect(selectedSidebarKey(built, "/classrooms/new")).toBe("/classrooms");
    expect(selectedSidebarKey(built, "/classrooms/find")).toBe("/classrooms/find");
    expect(selectedSidebarKey(built, "/courses/4")).toBe("/courses");
  });

  it("selects nothing for an unknown page", () => {
    expect(selectedSidebarKey(built, "/profile")).toBeNull();
  });

  it("keeps the item you came from lit on a video or course page", () => {
    // A lesson opened from a classroom's course, from My courses, or from My videos.
    expect(selectedSidebarKey(built, "/video-subtitles/library/444", "", "/classrooms")).toBe("/classrooms");
    expect(selectedSidebarKey(built, "/video-subtitles/library/444", "", "/courses")).toBe("/courses");
    expect(selectedSidebarKey(built, "/video-subtitles/library/444", "", "/video-subtitles/mylibrary")).toBe("/video-subtitles/mylibrary");
    expect(selectedSidebarKey(built, "/courses/47", "", "/classrooms")).toBe("/classrooms");
  });

  it("falls back to the URL without a known origin, and only uses it on shared pages", () => {
    // A pasted link has no origin.
    expect(selectedSidebarKey(built, "/video-subtitles/library/444")).toBe("/video-subtitles/library");
    // An item this menu doesn't show is ignored.
    const basic = buildSidebarItems({});
    expect(selectedSidebarKey(basic, "/video-subtitles/library/444", "", "/conversation")).toBe("/video-subtitles/library");
    expect(selectedSidebarKey(built, "/video-subtitles/library/444", "", "/nowhere")).toBe("/video-subtitles/library");
    // Leftover state on an ordinary page doesn't override it.
    expect(selectedSidebarKey(built, "/classrooms/find", "", "/courses")).toBe("/classrooms/find");
    expect(selectedSidebarKey(built, "/video-subtitles/library", "", "/classrooms")).toBe("/video-subtitles/library");
  });
});

describe("sidebar counts", () => {
  const built = buildSidebarItems({});
  const find = (items, key) => items.flatMap((e) => e.children || [e]).find((e) => e.key === key);

  it("shows how many people are waiting next to My classrooms", () => {
    const marked = withCounts(built, { "/classrooms": 3 });
    const entry = find(marked, "/classrooms");
    expect(entry.className).toBe("tm-sidebar-alert");
    render(<div>{entry.label}</div>);
    expect(screen.getByText("My classrooms")).toBeInTheDocument();
    expect(screen.getByText(", 3 waiting")).toBeInTheDocument();
    // the rest of the menu, and its keys, stay the same
    expect(sidebarKeys(marked)).toEqual(sidebarKeys(built));
    expect(find(marked, "/courses")).toEqual(find(built, "/courses"));
  });

  it("leaves the item alone when nobody is waiting", () => {
    expect(withCounts(built, { "/classrooms": 0 })).toEqual(built);
    expect(withCounts(built)).toEqual(built);
  });
});

describe("user menu", () => {
  it("hides My Models and My Subscriptions with the store", () => {
    const hidden = buildUserMenu({ legacy_models_visible: false }).map((item) => item.key);
    expect(hidden).not.toContain("myModels");
    expect(hidden).not.toContain("mySubscriptions");
    expect(hidden).toEqual(expect.arrayContaining(["user_details", "setting", "logout"]));

    const shown = buildUserMenu({ legacy_models_visible: true }).map((item) => item.key);
    expect(shown).toEqual(expect.arrayContaining(["myModels", "mySubscriptions"]));
  });
});

describe("app chrome", () => {
  // SelectLayout shows the header and sidebar only on pages whose first path segment is in
  // noAuthLayoutPages; /explain and /learn once shipped without them.
  const firstSegment = (path) => path.split("?")[0].split("/")[1] || "";
  const everyFlag = new Proxy({}, { get: () => true });

  it("keeps the sidebar on every page the sidebar links to", () => {
    for (const key of sidebarKeys(buildSidebarItems(everyFlag))) {
      expect(noAuthLayoutPages, key).toContain(firstSegment(key));
    }
  });

  it("keeps the sidebar on every page a Home card opens", () => {
    for (const task of HOME_TASKS) expect(noAuthLayoutPages, task.path).toContain(firstSegment(task.path));
  });
});
