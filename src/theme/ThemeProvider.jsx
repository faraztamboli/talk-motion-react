import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { ConfigProvider, theme as antdTheme } from "antd";
import { useFlag } from "../hooks/useFlag";
import usePreferences, { setPreferences } from "../features/preferences/store";
import { themeChanges, themeChoice } from "../features/preferences/prefs";
import { THEMES, antdComponents, antdTokens, themeStylesheet } from "./tokens";

/**
 * Light, dark and high-contrast themes from one set of tokens (Deaf-first WP2, owner decision D-10),
 * and the reading preferences (Deaf-first WP3).
 *
 * The person chooses System, Light, Dark or High contrast. The theme in use is kept in
 * tm_theme_resolved, which the inline script in index.html applies to <html data-theme> before
 * the first paint, so the page never flashes the wrong theme. The choice itself is kept in
 * tm_theme, or (preferences flag) in the preferences document, where colours and contrast are
 * two settings and high contrast wins.
 *
 * Until the theme_choice flag is on, everyone gets the light theme whatever they chose: the
 * pages still have hard-coded light surfaces (DESIGN_AUDIT.md section 4), and a dark theme over
 * them would make text unreadable.
 *
 * With the preferences flag, text size, line spacing and reduced motion apply too: as attributes
 * on <html> for the app's own CSS (index.css) and as antd tokens. Without it neither is set, and
 * the app looks exactly as before.
 */

export const THEME_CHOICES = ["system", "light", "dark", "high-contrast"];
export const THEME_KEY = "tm_theme";
export const RESOLVED_KEY = "tm_theme_resolved";
const STYLE_ID = "tm-theme-tokens";

// antd sizes for the text size setting (its default is 14 px) and line heights for spacing.
export const FONT_SIZES = { s: 13, m: 14, l: 16, xl: 18 };
export const LINE_HEIGHTS = { normal: null, relaxed: 1.75, loose: 2 };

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

/** Put the token stylesheet in the page once. */
export function ensureThemeStylesheet(doc = globalThis.document) {
  if (!doc || doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = themeStylesheet();
  doc.head.appendChild(style);
}

/** antd token changes for the reading preferences; empty when everything is at its default. */
export function readingTokens(accessibility) {
  const out = {};
  const size = FONT_SIZES[accessibility.text_size];
  if (size && size !== FONT_SIZES.m) out.fontSize = size;
  const line = LINE_HEIGHTS[accessibility.line_spacing];
  if (line) out.lineHeight = line;
  if (accessibility.reduced_motion === "on") out.motion = false;
  return out;
}

const ThemeContext = createContext({ choice: "system", theme: "light", available: false, setChoice: () => {} });

export function useTheme() {
  return useContext(ThemeContext);
}

export default function ThemeProvider({ children, direction }) {
  const available = useFlag("theme_choice");
  const prefsOn = useFlag("preferences");
  const [prefs] = usePreferences();
  const [legacyChoice, setLegacyChoice] = useState(() => (THEME_CHOICES.includes(read(THEME_KEY)) ? read(THEME_KEY) : "system"));
  const choice = prefsOn ? themeChoice(prefs) : legacyChoice;
  const [system, setSystem] = useState(systemTheme);
  const theme = resolveTheme(choice, available, () => system);
  const a = prefs.accessibility;
  const textSize = prefsOn ? a.text_size : null;
  const lineSpacing = prefsOn ? a.line_spacing : null;
  const motion = prefsOn ? a.reduced_motion : null;

  // Follow the device when the person chose System.
  useEffect(() => {
    const queries = ["(prefers-color-scheme: dark)", "(prefers-contrast: more)", "(forced-colors: active)"].map(media).filter(Boolean);
    const update = () => setSystem(systemTheme());
    queries.forEach((q) => q.addEventListener?.("change", update));
    return () => queries.forEach((q) => q.removeEventListener?.("change", update));
  }, []);

  useEffect(() => {
    ensureThemeStylesheet();
    const root = globalThis.document?.documentElement;
    if (root) root.dataset.theme = theme;
    // The inline script reads this on the next visit; without the flag there is nothing to restore.
    write(RESOLVED_KEY, available ? theme : null);
  }, [theme, available]);

  // Reading preferences on <html> (index.css). Removed when the flag is off.
  useEffect(() => {
    const root = globalThis.document?.documentElement;
    if (!root) return;
    const set = (name, value) => {
      if (value) root.setAttribute(name, value);
      else root.removeAttribute(name);
    };
    set("data-text-scale", textSize && textSize !== "m" ? textSize : null);
    set("data-line-spacing", lineSpacing && lineSpacing !== "normal" ? lineSpacing : null);
    set("data-motion", motion === "on" ? "on" : null);
  }, [textSize, lineSpacing, motion]);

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

  // Without either flag, antd keeps its defaults: the app looks exactly as it did before.
  // With preferences on, always an object: switching ConfigProvider's theme between none and an
  // object rebuilds everything under it, which would drop the settings page's unsaved preview.
  const antd = useMemo(() => {
    const reading = prefsOn ? readingTokens({ text_size: textSize, line_spacing: lineSpacing, reduced_motion: motion }) : {};
    if (!available && !prefsOn) return undefined;
    if (!available) return { token: reading };
    return {
      algorithm: theme === "light" ? antdTheme.defaultAlgorithm : antdTheme.darkAlgorithm,
      token: { ...antdTokens(theme), ...reading },
      components: antdComponents(theme),
    };
  }, [theme, available, prefsOn, textSize, lineSpacing, motion]);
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
