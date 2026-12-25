import React from "react";
import { Badge } from "antd";
import {
  BookOutlined,
  CameraOutlined,
  CompassOutlined,
  HeartOutlined,
  HistoryOutlined,
  HomeOutlined,
  LineChartOutlined,
  MessageOutlined,
  PlayCircleOutlined,
  ShopOutlined,
  SoundOutlined,
  TeamOutlined,
  TranslationOutlined,
  VideoCameraAddOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  UsergroupAddOutlined,
} from "@ant-design/icons";
import { DESTINATIONS, navFeatures } from "../features/registry/features";
import { featureIcon } from "../features/launcher/icons";

/**
 * The sidebar is a short, flat list in plain words, grouped by what a person wants to do.
 * No nested menus: every destination is one click away.
 *
 * An item's `key` is its URL, so the menu can navigate by key and highlight the current page
 * (see `selectedSidebarKey`). Items tagged with a `flag` only show while that flag is on
 * (see src/config/flags.js).
 */
const LEGACY = "legacy_models_visible";

const item = (label, key, icon, flag) => ({ label, key, icon, flag });
const group = (label, key, children, flag) => ({ type: "group", label, key, children, flag });

const items = [
  item("Home", "/dashboard", <HomeOutlined />),

  group("Talk", "g-talk", [
    item("Talk with someone", "/conversation", <MessageOutlined />, "conversation_v2"),
    item("Past conversations", "/conversation/history", <HistoryOutlined />, "conversation_v2"),
    item("Speaking for me", "/conversation/speaking", <SoundOutlined />, "conversation_v2"),
    item("Understand a letter", "/explain", <FileTextOutlined />, "conversation_v2"),
    item("Translate", "/converter", <TranslationOutlined />),
  ]),

  group("Videos", "g-videos", [
    item("My videos", "/video-subtitles/mylibrary", <PlayCircleOutlined />),
    item("Make a video", "/video-subtitles/designer", <VideoCameraAddOutlined />),
  ]),

  group("Teach and learn", "g-teach", [
    item("My classrooms", "/classrooms", <TeamOutlined />),
    item("My courses", "/courses", <BookOutlined />),
    item("Join a classroom", "/classrooms/find", <UsergroupAddOutlined />),
    item("Learn signs at home", "/learn", <HeartOutlined />, "conversation_v2"),
    item("Signs to record", "/signs-to-record", <CameraOutlined />, "sign_board"),
  ]),

  group(
    "Sign models",
    "g-models",
    [
      item("My sign models", "/models", <ExperimentOutlined />, LEGACY),
      item("Models I can train", "/models?show=trainable", <ExperimentOutlined />, LEGACY),
    ],
    LEGACY
  ),

  group("Explore", "g-find", [
    item("Find videos", "/video-subtitles/library", <CompassOutlined />),
    item("Find sign models", "/store/models", <CompassOutlined />, LEGACY),
  ]),

  group("Your places", "g-places", [
    item("Locations", "/locations", <ShopOutlined />, "has_locations"),
    item("Site analytics", "/admin/analytics", <LineChartOutlined />, "platform_admin"),
  ]),
];

function visible(entry, flags) {
  return !entry.flag || Boolean(flags[entry.flag]);
}

function strip(entry) {
  // eslint-disable-next-line no-unused-vars
  const { flag, ...rest } = entry;
  return rest;
}

/**
 * Switches that come from the signed-in API account rather than feature flags: whether the
 * person works at a venue location, and whether they are a platform admin.
 */
export function accountFlags(apiUser) {
  return {
    has_locations: Boolean(apiUser?.is_platform_admin) || (apiUser?.orgs || []).some((o) => o.kind === "venue"),
    platform_admin: Boolean(apiUser?.is_platform_admin),
  };
}

/** Sidebar items for the current flags. A section with nothing left to show disappears. */
export function buildSidebarItems(flags = {}) {
  const out = [];
  for (const entry of items) {
    if (!visible(entry, flags)) continue;
    if (!entry.children) {
      out.push(strip(entry));
      continue;
    }
    const children = entry.children.filter((child) => visible(child, flags)).map(strip);
    if (children.length === 0) continue;
    out.push({ ...strip(entry), children });
  }
  return out;
}

/**
 * The sidebar with the `destinations` flag (Deaf-first WP4): Home, then the four other
 * destinations, each a section that opens to its features. Built from the feature registry,
 * so it lists exactly what search and the hub pages list (TM-INV-014). Each section starts with
 * its hub page ("Everything in Learn"), which also shows the settings and help the menu leaves
 * out. Section keys start with "d-" (see destinationOpenKey).
 */
export function buildDestinationItems(flags = {}) {
  const features = navFeatures(flags);
  const out = [];
  for (const destination of DESTINATIONS) {
    if (destination.id === "home") {
      out.push({ label: destination.name, key: destination.route, icon: <HomeOutlined /> });
      continue;
    }
    const children = [
      { label: `Everything in ${destination.name}`, key: destination.route, icon: featureIcon(destination.icon) },
      ...features
        .filter((f) => f.destination === destination.id)
        .map((f) => ({ label: f.menu || f.name, key: f.route, icon: featureIcon(f.icon) })),
    ];
    out.push({ label: destination.name, key: `d-${destination.id}`, icon: featureIcon(destination.icon), children });
  }
  return out;
}

/** The section key to open for a destination id ("learn" -> "d-learn"); none for Home. */
export function destinationOpenKey(destinationId) {
  return destinationId && destinationId !== "home" ? `d-${destinationId}` : null;
}

/**
 * The icon-only (collapsed) sidebar can't show section names, which get cut off, so sections
 * become thin dividers. Labels stay for the hover tooltips. Destination sections (sub-menus)
 * stay as they are: collapsed, they open as a pop-out list beside the icon.
 */
export function collapsedSidebarItems(built) {
  const out = [];
  built.forEach((entry) => {
    if (!entry.children || entry.type !== "group") {
      out.push(entry);
      return;
    }
    out.push({ type: "divider", key: `${entry.key}-divider` });
    out.push(...entry.children);
  });
  return out;
}

/**
 * Puts a count next to items that have something waiting, e.g. `{ "/classrooms": 3 }` for three
 * people asking to join. A zero count leaves the item as it was. The count is part of the
 * label, so screen readers and the collapsed tooltip say it too; collapsed, the icon gets a dot.
 */
export function withCounts(built, counts = {}) {
  const mark = (entry, total) => {
    const count = total ?? Number(counts[entry.key] || 0);
    if (count <= 0) return entry;
    return {
      ...entry,
      className: "tm-sidebar-alert",
      label: (
        <span className="tm-sidebar-count">
          <span>{entry.label}</span>
          <span aria-hidden="true">
            <Badge count={count} overflowCount={99} title={`${count} waiting`} />
          </span>
          <span className="tm-visually-hidden">{`, ${count} waiting`}</span>
        </span>
      ),
    };
  };
  // A closed destination section hides its items, so it carries their total too.
  const markSection = (entry) => {
    const children = entry.children.map((child) => mark(child));
    if (entry.type === "group") return { ...entry, children };
    const total = entry.children.reduce((sum, child) => sum + Number(counts[child.key] || 0), 0);
    return total > 0 ? { ...mark(entry, total), children } : { ...entry, children };
  };
  return built.map((entry) => (entry.children ? markSection(entry) : mark(entry)));
}

/** Every navigable key in a built menu, in order. */
export function sidebarKeys(built) {
  return built.flatMap((entry) => (entry.children ? entry.children.map((c) => c.key) : [entry.key]));
}

// Pages that belong to a menu item without sitting under its URL.
const ALIASES = [[/^\/classroom\//, "/classrooms"]];

// Pages reached from several menu items: a video (from a course, My videos or Find videos) and
// a course (from My courses or a classroom). Their URL alone would always pick one item (every
// video sits under /video-subtitles/library, "Find videos"), so links into them pass the item
// they came from as router state (see useNavState) and that item stays highlighted.
const SHARED_PAGES = [/^\/video-subtitles\/library\/[^/]+/, /^\/courses\/[^/]+/];

/**
 * The menu key for the current page. On a shared page, the item the person came from
 * (`navFrom`, when it is in this menu). Otherwise an exact match (including the query string)
 * wins, then the longest path that the URL sits under.
 */
export function selectedSidebarKey(built, pathname, search = "", navFrom = null) {
  const keys = sidebarKeys(built);
  if (navFrom && keys.includes(navFrom) && SHARED_PAGES.some((p) => p.test(pathname))) return navFrom;
  for (const [pattern, key] of ALIASES) {
    if (pattern.test(pathname) && keys.includes(key)) return key;
  }
  const full = pathname + search;
  if (keys.includes(full)) return full;
  let best = null;
  for (const key of keys) {
    const path = key.split("?")[0];
    // /models?show=trainable only matches on its query; plain /models is the fallback.
    if (key.includes("?")) continue;
    const under = pathname === path || pathname.startsWith(path + "/");
    if (under && (!best || path.length > best.split("?")[0].length)) best = key;
  }
  if (pathname === "/") return "/dashboard";
  return best;
}

export default items;
