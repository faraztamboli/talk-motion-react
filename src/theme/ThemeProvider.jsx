import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useSelector } from "react-redux";
import { ConfigProvider, theme as antdTheme } from "antd";
import { useFlag } from "../hooks/useFlag";
import { THEMES, antdComponents, antdTokens, themeStylesheet } from "./tokens";
import { RESOLVED_KEY, rememberStartupTheme, startupTheme } from "./startupTheme";
// The token variables as a static stylesheet: the build puts it in a <link> in <head>, so the
// first paint already has the colours (it used to be injected by JavaScript, finding P1-2).
import "./tokens.css";
// Shared component styles allowed by owner decision D-10 (each one listed in the file).
import "./components.css";

/**
 * Light, dark and high-contrast themes from one set of tokens (Deaf-first WP2, owner decision D-10).
 *
 * The person chooses System, Light, Dark or High contrast. The choice is kept in localStorage
 * (tm_theme, a setting of this device) and the theme in use in tm_theme_resolved, tagged with the
 * account it belongs to (startupTheme.js), which the inline script in index.html applies to
 * <html data-theme> before the first paint.
 *
 * No flash on start (finding P1-2): while a stored session is still being checked, or the API
 * cannot be reached, the user's flags are not known yet. The provider then keeps the theme already
 * on the page (the first-paint theme, or the last one in use) instead of falling back to light,
 * and only writes tm_theme_resolved once the flags are known. antd always gets a theme object, so
 * the flags arriving never remounts the app.
 *
 * Until the theme_choice flag is on, everyone gets the light theme whatever they chose: the
 * pages still have hard-coded light surfaces (DESIGN_AUDIT.md section 4), and a dark theme over
 * them would make text unreadable.
 */

export const THEME_CHOICES = ["system", "light", "dark", "high-contrast"];
export const THEME_KEY = "tm_theme";
export { RESOLVED_KEY };
const STYLE_ID = "tm-theme-tokens";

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

/** antd's own defaults, as an object: switching between no theme and a theme remounts the app. */
const DEFAULT_ANTD = Object.freeze({ hashed: true });

export default function ThemeProvider({ children, direction }) {
  const available = useFlag("theme_choice");
  const flagsKnown = useSelector(selectFlagsKnown);
  const account = useSelector(selectAccount);
  const [choice, setChoiceState] = useState(() => (THEME_CHOICES.includes(read(THEME_KEY)) ? read(THEME_KEY) : "system"));
  const [system, setSystem] = useState(systemTheme);
  // The theme on the page while the flags are unknown: first the one painted by index.html.
  const held = useRef(null);
  if (held.current === null) held.current = startupTheme();
  const theme = flagsKnown ? resolveTheme(choice, available, () => system) : held.current;
  const themed = flagsKnown ? available : theme !== "light";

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

  const setChoice = useCallback((next) => {
    if (!THEME_CHOICES.includes(next)) return;
    setChoiceState(next);
    write(THEME_KEY, next);
  }, []);

  // Without the flag, antd keeps its own default tokens. The shared component corrections in
  // components.css still apply to everyone (DESIGN_AUDIT.md section 10, D-10).
  const antd = useMemo(
    () =>
      themed
        ? {
            hashed: true,
            algorithm: theme === "light" ? antdTheme.defaultAlgorithm : antdTheme.darkAlgorithm,
            token: antdTokens(theme),
            components: antdComponents(theme),
          }
        : DEFAULT_ANTD,
    [theme, themed]
  );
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
