import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useSelector } from "react-redux";
import { ConfigProvider, theme as antdTheme } from "antd";
import { useFlag } from "../hooks/useFlag";
import usePreferences, { setPreferences } from "../features/preferences/store";
import { themeChanges, themeChoice } from "../features/preferences/prefs";
import { THEMES, antdComponents, antdTokens, themeStylesheet } from "./tokens";
import { RESOLVED_KEY, rememberStartupTheme, startupTheme } from "./startupTheme";
// The token variables as a static stylesheet: the build puts it in a <link> in <head>, so the
// first paint already has the colours (it used to be injected by JavaScript, finding P1-2).
import "./tokens.css";
// Shared component styles allowed by owner decision D-10 (each one listed in the file).
import "./components.css";

/**
 * Light, dark and high-contrast themes from one set of tokens (Deaf-first WP2, owner decision D-10),
 * and the reading preferences (Deaf-first WP3).
 *
 * The person chooses System, Light, Dark or High contrast. The choice is kept in tm_theme (a
 * setting of this device) or, with the preferences flag, in the account's preferences document,
 * where colours and contrast are two settings and high contrast wins. The theme in use is kept in
 * tm_theme_resolved, tagged with the account it belongs to (startupTheme.js), which the inline
 * script in index.html applies to <html data-theme> before the first paint.
 *
 * No flash on start (finding P1-2): while a stored session is still being checked, or the API
 * cannot be reached, the user's flags are not known yet. The provider then keeps the theme already
 * on the page (the first-paint theme, or the last one in use) instead of falling back to light,
 * and only writes tm_theme_resolved once the flags are known. antd always gets a theme object, so
 * the flags arriving never remounts the app (which would also drop the settings page's preview).
 *
 * Until the theme_choice flag is on, everyone gets the light theme whatever they chose: the
 * pages still have hard-coded light surfaces (DESIGN_AUDIT.md section 4), and a dark theme over
 * them would make text unreadable.
 *
 * With the preferences flag, text size, line spacing and reduced motion apply too: as attributes
 * on <html> for the app's own CSS (index.css) and as antd tokens. antd's text then follows the
 * page's root font size, which includes both the text size setting and the browser's own font
 * size (antd sets its sizes in px and ignored the browser setting, independent review). Without
 * the flag neither is set.
 */

export const THEME_CHOICES = ["system", "light", "dark", "high-contrast"];
export const THEME_KEY = "tm_theme";
export { RESOLVED_KEY };
const STYLE_ID = "tm-theme-tokens";

// antd sizes for the text size setting (its default is 14 px) and line heights for spacing.
export const FONT_SIZES = { s: 13, m: 14, l: 16, xl: 18 };
export const LINE_HEIGHTS = { normal: null, relaxed: 1.75, loose: 2 };
/** antd's default control height (px) at its 14 px base. */
const CONTROL_HEIGHT = 32;

function read(key) {
  try {
    return globalThis.localStorage?.getItem(key) || null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, value);
  } catch {
    // remembered for this visit only
  }
}

const media = (query) => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query) : null);

/** What the device asks for: high contrast beats dark, dark beats light. */
export function systemTheme() {
  if (media("(prefers-contrast: more)")?.matches || media("(forced-colors: active)")?.matches) return "high-contrast";
  if (media("(prefers-color-scheme: dark)")?.matches) return "dark";
  return "light";
}

/** The theme to use for a choice, or light while themes are not released. */
export function resolveTheme(choice, enabled, system = systemTheme) {
  if (!enabled) return "light";
  if (THEMES.includes(choice)) return choice;
  return system();
}

/**
 * Put the token stylesheet in a page that lacks it (tokens.css is imported above; this is kept
 * for pages and tests that render outside the app's build).
 */
export function ensureThemeStylesheet(doc = globalThis.document) {
  if (!doc || doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = themeStylesheet();
  doc.head.appendChild(style);
}

/**
 * antd token changes for the reading preferences; empty when everything is at its default.
 * `rootPx`, the page's root font size, when known: antd's 14 px base then scales with it. The
 * root holds the Text size preference and the browser's own font-size setting, so antd follows
 * both. Control heights grow with the text (never below antd's 32 px), so larger text in a
 * button or field is not squeezed into a box sized for 14 px (T-1, 2026-12-17).
 */
export function readingTokens(accessibility, rootPx = null) {
  const out = {};
  const size = rootPx ? Math.round((rootPx * FONT_SIZES.m) / 16) : FONT_SIZES[accessibility.text_size];
  if (size && size !== FONT_SIZES.m) {
    out.fontSize = size;
    out.controlHeight = Math.max(CONTROL_HEIGHT, Math.round((CONTROL_HEIGHT * size) / FONT_SIZES.m));
  }
  const line = LINE_HEIGHTS[accessibility.line_spacing];
  if (line) out.lineHeight = line;
  if (accessibility.reduced_motion === "on") out.motion = false;
  return out;
}

/** The root font size in px, or null where the page has none (tests). */
function rootFontPx() {
  const root = globalThis.document?.documentElement;
  if (!root || typeof getComputedStyle !== "function") return null;
  const px = parseFloat(getComputedStyle(root).fontSize);
  return Number.isFinite(px) && px > 0 ? px : null;
}

const ThemeContext = createContext({ choice: "system", theme: "light", available: false, setChoice: () => {} });

export function useTheme() {
  return useContext(ThemeContext);
}

/**
 * Whether the signed-in user's own flags are known: they came from the API, or there is no API
 * session at all. Not while a stored session is being checked (authenticating) or the API could
 * not be reached (failed): the flags then are only the build's defaults.
 */
const selectFlagsKnown = (state) => !state.apiAuth || state.flags?.source === "server" || state.apiAuth.status === "unavailable";
const selectAccount = (state) => (state.apiAuth?.status === "authenticated" ? state.apiAuth.user?.id || null : null);
/**
 * Deaf-first WP15: the API could not be reached, and the flags in use are the ones the server
 * last gave this account, kept on the device (features/offline/lastFlags.js). They decide the
 * theme as the server's would; before, antd was left without the theme's colours on such a visit
 * (light text contrast 3.4:1 to 4.1:1). The remembered start-up theme is not rewritten from them.
 */
const selectFlagsFromDevice = (state) => state.flags?.source === "device";

export default function ThemeProvider({ children, direction }) {
  const available = useFlag("theme_choice");
  const prefsOn = useFlag("preferences");
  const flagsKnown = useSelector(selectFlagsKnown);
  const account = useSelector(selectAccount);
  const [prefs] = usePreferences();
  const [legacyChoice, setLegacyChoice] = useState(() => (THEME_CHOICES.includes(read(THEME_KEY)) ? read(THEME_KEY) : "system"));
  const choice = prefsOn ? themeChoice(prefs) : legacyChoice;
  const [system, setSystem] = useState(systemTheme);
  // The theme on the page while the flags are unknown: first the one painted by index.html.
  const held = useRef(null);
  if (held.current === null) held.current = startupTheme();
  const fromDevice = useSelector(selectFlagsFromDevice);
  const decided = flagsKnown || fromDevice;
  const theme = decided ? resolveTheme(choice, available, () => system) : held.current;
  const themed = decided ? available : theme !== "light";
  const a = prefs.accessibility;
  const textSize = prefsOn ? a.text_size : null;
  const lineSpacing = prefsOn ? a.line_spacing : null;
  const motion = prefsOn ? a.reduced_motion : null;
  const [rootPx, setRootPx] = useState(null);

  // Follow the device when the person chose System.
  useEffect(() => {
    const queries = ["(prefers-color-scheme: dark)", "(prefers-contrast: more)", "(forced-colors: active)"].map(media).filter(Boolean);
    const update = () => setSystem(systemTheme());
    queries.forEach((q) => q.addEventListener?.("change", update));
    return () => queries.forEach((q) => q.removeEventListener?.("change", update));
  }, []);

  useEffect(() => {
    const root = globalThis.document?.documentElement;
    if (root) root.dataset.theme = theme;
    if (!flagsKnown) return;
    held.current = theme;
    // The inline script reads this on the next visit, for this account only; without the flag
    // there is nothing to restore.
    rememberStartupTheme(available ? theme : "light", account);
  }, [theme, available, flagsKnown, account]);

  // Reading preferences on <html> (index.css). Removed when the flag is off. Then antd follows
  // the root font size that results; without the flag that is the browser's own font-size
  // setting (16 px unless the person changed it, and then antd is left exactly as before).
  useLayoutEffect(() => {
    const root = globalThis.document?.documentElement;
    if (!root) return;
    const set = (name, value) => {
      if (value) root.setAttribute(name, value);
      else root.removeAttribute(name);
    };
    set("data-text-scale", textSize && textSize !== "m" ? textSize : null);
    set("data-line-spacing", lineSpacing && lineSpacing !== "normal" ? lineSpacing : null);
    set("data-motion", motion === "on" ? "on" : null);
    setRootPx(rootFontPx());
  }, [textSize, lineSpacing, motion, prefsOn]);

  const setChoice = useCallback(
    (next) => {
      if (!THEME_CHOICES.includes(next)) return;
      if (prefsOn) {
        setPreferences(themeChanges(next));
        return;
      }
      setLegacyChoice(next);
      write(THEME_KEY, next);
    },
    [prefsOn]
  );

  // Always an object (hashed as antd's own default): switching ConfigProvider's theme between
  // none and an object rebuilds everything under it. Without either flag the object holds no
  // token changes, so antd keeps its defaults; the shared component corrections in
  // components.css still apply to everyone (DESIGN_AUDIT.md section 10, D-10).
  const antd = useMemo(() => {
    const reading = readingTokens(prefsOn ? { text_size: textSize, line_spacing: lineSpacing, reduced_motion: motion } : {}, rootPx);
    if (!themed) return { hashed: true, token: reading };
    return {
      hashed: true,
      algorithm: theme === "light" ? antdTheme.defaultAlgorithm : antdTheme.darkAlgorithm,
      token: { ...antdTokens(theme), ...reading },
      components: antdComponents(theme),
    };
  }, [theme, themed, prefsOn, textSize, lineSpacing, motion, rootPx]);
  const value = useMemo(() => ({ choice, theme, available, setChoice }), [choice, theme, available, setChoice]);

  return (
    <ThemeContext.Provider value={value}>
      <ConfigProvider direction={direction} theme={antd}>
        {children}
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}

ThemeProvider.propTypes = {
  children: PropTypes.node,
  direction: PropTypes.oneOf(["ltr", "rtl"]),
};
