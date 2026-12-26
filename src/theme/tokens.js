/**
 * Semantic design tokens (Deaf-first Phase 1, WP2; owner decision D-10).
 *
 * One source for every theme. Components and CSS read the role a colour plays ("text-muted",
 * "action-primary-bg"), never a raw value, so a theme is a different set of values, not a CSS
 * override. Every text pair is checked by theme.contrast.test.js: AA (4.5:1) in light and dark,
 * AAA (7:1) in high contrast, captions AAA everywhere, non-text (borders, focus) 3:1.
 *
 * Video stages and caption overlays are dark in every theme: video reads best on black, and a
 * caption over video must not change with the page theme.
 */

export const THEMES = ["light", "dark", "high-contrast"];

/** name -> CSS custom property (--tm-<name>) and its value per theme. */
export const COLOR_TOKENS = {
  // Page and surfaces
  "bg-app": { light: "#f5f6f8", dark: "#0f1115", "high-contrast": "#000000" },
  "surface-primary": { light: "#ffffff", dark: "#181b21", "high-contrast": "#000000" },
  "surface-secondary": { light: "#eef1f5", dark: "#20242c", "high-contrast": "#0a0a0a" },
  // Text
  "text-primary": { light: "#16181d", dark: "#f2f4f7", "high-contrast": "#ffffff" },
  "text-secondary": { light: "#3f4651", dark: "#c9ced6", "high-contrast": "#ffffff" },
  "text-muted": { light: "#555d69", dark: "#a8afba", "high-contrast": "#e8e8e8" },
  // Interactive controls (inputs, switches, chips)
  "control-bg": { light: "#ffffff", dark: "#14171c", "high-contrast": "#000000" },
  "control-border": { light: "#6b7280", dark: "#8b93a1", "high-contrast": "#ffffff" },
  // Actions
  "action-primary-bg": { light: "#0b57d0", dark: "#8ab4f8", "high-contrast": "#ffff00" },
  "action-primary-fg": { light: "#ffffff", dark: "#0b1d3a", "high-contrast": "#000000" },
  "action-secondary-bg": { light: "#ffffff", dark: "#181b21", "high-contrast": "#000000" },
  "action-secondary-fg": { light: "#0b57d0", dark: "#8ab4f8", "high-contrast": "#ffff00" },
  "action-secondary-border": { light: "#0b57d0", dark: "#8ab4f8", "high-contrast": "#ffff00" },
  // Under a pointer and while pressed: the words and edge of a button or link, and the
  // background of a primary button. A step further from the surface than the action colour, so
  // it never loses contrast (the toolkit's own derived colours were paler: 4.31:1 for a button's
  // words and 2.24:1 for a link's, on white).
  "action-hover": { light: "#0842a0", dark: "#aecbfa", "high-contrast": "#ffff66" },
  "action-destructive-bg": { light: "#b42318", dark: "#f28b82", "high-contrast": "#ff9b9b" },
  "action-destructive-fg": { light: "#ffffff", dark: "#2b0b08", "high-contrast": "#000000" },
  // Status (text on its own tint, and on plain surfaces)
  "status-success-fg": { light: "#166534", dark: "#81c995", "high-contrast": "#7dff7d" },
  "status-success-bg": { light: "#e7f6ec", dark: "#11261a", "high-contrast": "#000000" },
  "status-warning-fg": { light: "#8a3b00", dark: "#fdd663", "high-contrast": "#ffd700" },
  "status-warning-bg": { light: "#fff5e5", dark: "#2b2310", "high-contrast": "#000000" },
  "status-error-fg": { light: "#b42318", dark: "#f6aea9", "high-contrast": "#ff9b9b" },
  "status-error-bg": { light: "#fdeceb", dark: "#2c1312", "high-contrast": "#000000" },
  // The current place (tab, row) and quiet information tints: always with a second cue too
  // High contrast: a grey a step off the black surface (it was #000, the same as the surface).
  "selected-bg": { light: "#e6efff", dark: "#1c2b4a", "high-contrast": "#1f1f1f" },
  // Focus and borders
  "focus-ring": { light: "#0b57d0", dark: "#8ab4f8", "high-contrast": "#ffff00" },
  "border-subtle": { light: "#d7dce3", dark: "#343a46", "high-contrast": "#ffffff" },
  "border-strong": { light: "#6b7280", dark: "#8b93a1", "high-contrast": "#ffffff" },
  // Captions in the page (Conversation Mode)
  "caption-bg": { light: "#ffffff", dark: "#181b21", "high-contrast": "#000000" },
  "caption-text": { light: "#16181d", dark: "#f2f4f7", "high-contrast": "#ffffff" },
  // Speakers: always with a name label too, colour is never the only cue (TM-INV-009)
  "speaker-self-bg": { light: "#e8f0fe", dark: "#1c2b4a", "high-contrast": "#000000" },
  "speaker-self-fg": { light: "#0b3a82", dark: "#d2e3fc", "high-contrast": "#ffff00" },
  "speaker-self-border": { light: "#4c7fd6", dark: "#6f9be8", "high-contrast": "#ffff00" },
  "speaker-other-bg": { light: "#fff3e0", dark: "#3a2a12", "high-contrast": "#000000" },
  "speaker-other-fg": { light: "#6b3300", dark: "#fde2b8", "high-contrast": "#00ffff" },
  "speaker-other-border": { light: "#c06a00", dark: "#d79a4a", "high-contrast": "#00ffff" },
  // People in a group conversation (WP11): the square that carries a person's number. Six
  // colours, used in turn; the number and the name are always there too, so two people who share
  // a colour (the seventh and the first) are still told apart (TM-INV-009).
  "speaker-1": { light: "#0b57d0", dark: "#aecbfa", "high-contrast": "#ffff00" },
  "speaker-2": { light: "#9a4a00", dark: "#fdc98a", "high-contrast": "#00ffff" },
  "speaker-3": { light: "#1e6b3a", dark: "#a8dab5", "high-contrast": "#7dff7d" },
  "speaker-4": { light: "#6a3fb5", dark: "#d3bdf5", "high-contrast": "#ffffff" },
  "speaker-5": { light: "#00696b", dark: "#8ed6d8", "high-contrast": "#ffb000" },
  "speaker-6": { light: "#a3195b", dark: "#f5b0cf", "high-contrast": "#ff9bdc" },
  "speaker-number-fg": { light: "#ffffff", dark: "#101418", "high-contrast": "#000000" },
  // Video stages and captions over video: the same in every theme
  "video-stage": { light: "#000000", dark: "#000000", "high-contrast": "#000000" },
  "video-caption-bg": { light: "#000000", dark: "#000000", "high-contrast": "#000000" },
  "video-caption-text": { light: "#ffffff", dark: "#ffffff", "high-contrast": "#ffffff" },
  "video-overlay-fg": { light: "#ffffff", dark: "#ffffff", "high-contrast": "#ffffff" },
};

/** Opacity of the caption box and control scrims over video (composited over the picture). */
export const VIDEO_CAPTION_OPACITY = { light: 0.8, dark: 0.8, "high-contrast": 1 };

/** The colours people in a group conversation get, in turn (WP11). */
export const SPEAKER_COLOURS = ["speaker-1", "speaker-2", "speaker-3", "speaker-4", "speaker-5", "speaker-6"];

/** Pairs the contrast test checks: [foreground, background, kind]. */
export const CONTRAST_PAIRS = [
  ...["text-primary", "text-secondary", "text-muted"].flatMap((fg) =>
    ["bg-app", "surface-primary", "surface-secondary"].map((bg) => [fg, bg, "text"])
  ),
  ["text-primary", "control-bg", "text"],
  ["action-primary-fg", "action-primary-bg", "text"],
  ["action-secondary-fg", "action-secondary-bg", "text"],
  ["action-secondary-fg", "surface-primary", "text"],
  ["action-secondary-fg", "selected-bg", "text"],
  ["action-primary-fg", "action-hover", "text"],
  ...["bg-app", "surface-primary", "surface-secondary", "selected-bg"].map((bg) => ["action-hover", bg, "text"]),
  ["text-primary", "selected-bg", "text"],
  ["action-destructive-fg", "action-destructive-bg", "text"],
  ["status-success-fg", "status-success-bg", "text"],
  ["status-warning-fg", "status-warning-bg", "text"],
  ["status-error-fg", "status-error-bg", "text"],
  ["text-primary", "status-success-bg", "text"],
  ["text-primary", "status-warning-bg", "text"],
  ["text-primary", "status-error-bg", "text"],
  ["status-success-fg", "surface-primary", "text"],
  ["status-warning-fg", "surface-primary", "text"],
  ["status-error-fg", "surface-primary", "text"],
  ["caption-text", "caption-bg", "caption"],
  ["speaker-self-fg", "speaker-self-bg", "text"],
  ["speaker-other-fg", "speaker-other-bg", "text"],
  // A person's number on their colour, and the coloured square on everything it stands on.
  ...SPEAKER_COLOURS.map((name) => ["speaker-number-fg", name, "text"]),
  ...SPEAKER_COLOURS.flatMap((name) =>
    ["surface-primary", "surface-secondary", "bg-app", "caption-bg", "speaker-self-bg", "speaker-other-bg", "selected-bg"].map(
      (bg) => [name, bg, "non-text"]
    )
  ),
  ["video-caption-text", "video-caption-bg", "caption"],
  ["focus-ring", "surface-primary", "non-text"],
  ["focus-ring", "bg-app", "non-text"],
  ["control-border", "control-bg", "non-text"],
  ["control-border", "surface-primary", "non-text"],
  ["border-strong", "surface-primary", "non-text"],
  ["speaker-self-border", "surface-primary", "non-text"],
  ["speaker-other-border", "surface-primary", "non-text"],
];

/** Minimum ratio for a pair kind in a theme. */
export function minimumRatio(kind, theme) {
  if (kind === "non-text") return theme === "high-contrast" ? 4.5 : 3;
  if (kind === "caption") return 7;
  return theme === "high-contrast" ? 7 : 4.5;
}

export const cssVar = (name) => `var(--tm-${name})`;

/** The CSS custom properties of one theme, as "--tm-name: value;" lines. */
export function themeDeclarations(theme) {
  return Object.entries(COLOR_TOKENS)
    .map(([name, values]) => `--tm-${name}: ${values[theme]};`)
    .concat(`--tm-video-caption-opacity: ${VIDEO_CAPTION_OPACITY[theme]};`)
    .join("\n  ");
}

/** CSS for every theme, keyed by the data-theme attribute on <html>. Light is also the default. */
export function themeStylesheet() {
  return THEMES.map((theme) => {
    const selector = theme === "light" ? `:root, :root[data-theme="light"]` : `:root[data-theme="${theme}"]`;
    return `${selector} {\n  color-scheme: ${theme === "light" ? "light" : "dark"};\n  ${themeDeclarations(theme)}\n}`;
  }).join("\n\n");
}

/** antd tokens for a theme (the algorithm is chosen by the provider). */
/**
 * antd component colours that do not follow the global tokens. The sidebar is antd's "dark" menu,
 * whose item text is derived from colorTextLightSolid (the text on primary buttons) and whose
 * background is a fixed navy, so in dark and high contrast both are set here from the tokens.
 * Light keeps antd's own menu.
 */
export function antdComponents(theme) {
  if (theme === "light") return undefined;
  const v = (name) => COLOR_TOKENS[name][theme];
  // antd 5.6 names; Menu tokens apply to its light and dark menus alike, which is right here.
  return {
    Layout: { colorBgHeader: v("surface-primary"), colorBgBody: v("bg-app"), colorBgTrigger: v("surface-secondary") },
    Menu: {
      itemBg: v("surface-primary"),
      subMenuItemBg: v("surface-primary"),
      itemColor: v("text-secondary"),
      itemHoverColor: v("text-primary"),
      itemHoverBg: v("surface-secondary"),
      groupTitleColor: v("text-muted"),
      itemSelectedBg: v("action-primary-bg"),
      itemSelectedColor: v("action-primary-fg"),
    },
    // The chosen option also gets a 2px edge (components.css); the selected tint differs from
    // the track in every theme (finding P1-3: it was black on near-black in high contrast).
    Segmented: {
      itemColor: v("text-secondary"),
      itemHoverColor: v("text-primary"),
      itemHoverBg: v("surface-secondary"),
      itemActiveBg: v("surface-secondary"),
      itemSelectedBg: v("selected-bg"),
    },
  };
}

export function antdTokens(theme) {
  const v = (name) => COLOR_TOKENS[name][theme];
  return {
    colorPrimary: v("action-primary-bg"),
    colorLink: v("action-secondary-fg"),
    // antd derives these from colorPrimary and from its own blue, and the results fail AA as
    // text. Set from a token the contrast test checks, in every theme.
    colorPrimaryHover: v("action-hover"),
    colorPrimaryActive: v("action-hover"),
    colorPrimaryTextHover: v("action-hover"),
    colorPrimaryTextActive: v("action-hover"),
    colorLinkHover: v("action-hover"),
    colorLinkActive: v("action-hover"),
    colorError: v("status-error-fg"),
    colorWarning: v("status-warning-fg"),
    colorSuccess: v("status-success-fg"),
    // antd mixes a notice's background from the colours above, which are dark in the light theme:
    // warnings were a dull brown and confirmations grey. These are the ones the contrast test checks.
    colorErrorBg: v("status-error-bg"),
    colorWarningBg: v("status-warning-bg"),
    colorSuccessBg: v("status-success-bg"),
    colorText: v("text-primary"),
    colorTextSecondary: v("text-secondary"),
    colorTextTertiary: v("text-muted"),
    // antd's own defaults for these are semi-transparent and too faint on dark surfaces.
    colorTextDescription: v("text-muted"),
    colorTextPlaceholder: v("text-muted"),
    // Text on primary buttons and the selected menu item (antd paints it white otherwise).
    colorTextLightSolid: v("action-primary-fg"),
    colorBgLayout: v("bg-app"),
    colorBgContainer: v("surface-primary"),
    colorBgElevated: v("surface-primary"),
    colorBorder: v("control-border"),
    colorBorderSecondary: v("border-subtle"),
    // Focus must be visible on every control, in every theme.
    controlOutline: v("focus-ring"),
    controlOutlineWidth: theme === "high-contrast" ? 3 : 2,
  };
}
