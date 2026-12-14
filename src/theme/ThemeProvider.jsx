import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { ConfigProvider, theme as antdTheme } from "antd";
import { useFlag } from "../hooks/useFlag";
import { THEMES, antdComponents, antdTokens, themeStylesheet } from "./tokens";

/**
 * Light, dark and high-contrast themes from one set of tokens (Deaf-first WP2, owner decision D-10).
 *
 * The person chooses System, Light, Dark or High contrast. The choice is kept in localStorage
 * (tm_theme) and the theme in use in tm_theme_resolved, which the inline script in index.html
 * applies to <html data-theme> before the first paint, so the page never flashes the wrong theme.
 *
 * Until the theme_choice flag is on, everyone gets the light theme whatever they chose: the
 * pages still have hard-coded light surfaces (DESIGN_AUDIT.md section 4), and a dark theme over
 * them would make text unreadable.
 */

export const THEME_CHOICES = ["system", "light", "dark", "high-contrast"];
export const THEME_KEY = "tm_theme";
export const RESOLVED_KEY = "tm_theme_resolved";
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

/** Put the token stylesheet in the page once. */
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

export default function ThemeProvider({ children, direction }) {
  const available = useFlag("theme_choice");
  const [choice, setChoiceState] = useState(() => (THEME_CHOICES.includes(read(THEME_KEY)) ? read(THEME_KEY) : "system"));
  const [system, setSystem] = useState(systemTheme);
  const theme = resolveTheme(choice, available, () => system);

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

  const setChoice = useCallback((next) => {
    if (!THEME_CHOICES.includes(next)) return;
    setChoiceState(next);
    write(THEME_KEY, next);
  }, []);

  // Without the flag, antd keeps its defaults: the app looks exactly as it did before themes.
  const antd = useMemo(
    () =>
      available
        ? {
            algorithm: theme === "light" ? antdTheme.defaultAlgorithm : antdTheme.darkAlgorithm,
            token: antdTokens(theme),
            components: antdComponents(theme),
          }
        : undefined,
    [theme, available]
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
