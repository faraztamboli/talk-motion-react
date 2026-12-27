/**
 * Every theme must keep every text readable (owner rule: "Do not ship a theme that makes existing
 * functionality unreadable"). Ratios use WCAG 2.x relative luminance (utils/contrastChecker.js).
 */
import { describe, expect, it } from "vitest";
import { theme as antd } from "antd";
import { getContrastRatio } from "../utils/contrastChecker";
import { COLOR_TOKENS, CONTRAST_PAIRS, THEMES, VIDEO_CAPTION_OPACITY, antdTokens, minimumRatio, themeStylesheet } from "./tokens";

const HEX = /^#[0-9a-f]{6}$/i;

describe("design tokens", () => {
  it("define every token in every theme as a 6-digit hex colour", () => {
    for (const [name, values] of Object.entries(COLOR_TOKENS)) {
      for (const theme of THEMES) expect(values[theme], `${name} / ${theme}`).toMatch(HEX);
    }
  });

  for (const theme of THEMES) {
    it(`meet contrast minimums in the ${theme} theme`, () => {
      const failures = CONTRAST_PAIRS.map(([fg, bg, kind]) => {
        const ratio = getContrastRatio(COLOR_TOKENS[fg][theme], COLOR_TOKENS[bg][theme]);
        return { pair: `${fg} on ${bg}`, ratio: Number(ratio.toFixed(2)), need: minimumRatio(kind, theme) };
      }).filter((r) => r.ratio < r.need);
      expect(failures).toEqual([]);
    });
  }

  it("keep captions over video readable over a white picture (the worst case)", () => {
    for (const theme of THEMES) {
      const a = VIDEO_CAPTION_OPACITY[theme];
      // The box (black at opacity a) over pure white gives this grey.
      const level = Math.round(255 * (1 - a));
      const hex = `#${level.toString(16).padStart(2, "0").repeat(3)}`;
      expect(getContrastRatio(COLOR_TOKENS["video-caption-text"][theme], hex)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("emit one CSS block per theme, light also being the default", () => {
    const css = themeStylesheet();
    expect(css).toContain(`:root, :root[data-theme="light"]`);
    expect(css).toContain(`:root[data-theme="dark"]`);
    expect(css).toContain(`:root[data-theme="high-contrast"]`);
    expect(css).toContain("--tm-caption-text: #16181d;");
  });

  it("map to antd tokens from the same values", () => {
    expect(antdTokens("dark").colorBgContainer).toBe(COLOR_TOKENS["surface-primary"].dark);
    expect(antdTokens("high-contrast").controlOutlineWidth).toBe(3);
  });

  it.each(THEMES)("%s: a notice stands on the theme's own background, not on one antd mixes", (name) => {
    const made = antd.getDesignToken({ token: antdTokens(name) });
    [["colorErrorBg", "status-error-bg"], ["colorWarningBg", "status-warning-bg"], ["colorSuccessBg", "status-success-bg"]].forEach(([token, ours]) => {
      expect(made[token], token).toBe(COLOR_TOKENS[ours][name]);
      expect(CONTRAST_PAIRS).toContainEqual(["text-primary", ours, "text"]);
    });
  });

  // antd derives a paler colour for what is under the pointer or pressed (in the light theme
  // 4.31:1 for a button's words, 2.24:1 for a link's). The theme sets those from a token whose
  // pairs are checked above.
  it.each(THEMES)("%s: what is under the pointer or pressed takes the checked hover colour", (theme) => {
    const tokens = antdTokens(theme);
    const hover = COLOR_TOKENS["action-hover"][theme];
    ["colorPrimaryHover", "colorPrimaryActive", "colorPrimaryTextHover", "colorPrimaryTextActive", "colorLinkHover", "colorLinkActive"].forEach((name) => {
      expect(tokens[name], name).toBe(hover);
    });
    // and it is not the resting colour, so the pointer still shows
    expect(hover).not.toBe(COLOR_TOKENS["action-primary-bg"][theme]);
    ["bg-app", "surface-primary", "surface-secondary", "selected-bg"].forEach((bg) => {
      expect(CONTRAST_PAIRS).toContainEqual(["action-hover", bg, "text"]);
    });
    expect(CONTRAST_PAIRS).toContainEqual(["action-primary-fg", "action-hover", "text"]);
  });
});
