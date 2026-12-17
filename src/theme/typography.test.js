/**
 * Text follows the person's text size (Deaf-first T-1, 2026-12-17).
 *
 * TalkMotion's own text sizes come from the typography tokens (typography.css, in rem), so they
 * follow both the Text size preference and the browser's font-size setting. A font size in px
 * stays fixed, so this test refuses a new one unless it sizes something that is not text: an icon
 * glyph in a fixed box, a decorative cover letter, an avatar initial or an icon-only button
 * (TYPOGRAPHY_AUDIT.md says which and why).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");

function walk(dir, ext, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, ext, out);
    else if (ext.some((e) => name.endsWith(e)) && !/\.test\.[jt]sx?$/.test(name)) out.push(path);
  }
  return out;
}

const rel = (path) => relative(SRC, path).replace(/\\/g, "/");

/** Selectors whose px font size is not text (the same rules as TYPOGRAPHY_AUDIT.md). */
const NOT_TEXT = [
  /tm-tr-player-bar \.ant-btn|tm-viewer-toolbar \.ant-btn/, // icon-only player buttons
  /tm-launcher-btn--compact/, // icon-only button
  /is-done/, // a tick in place of a number
  /__icon\b|-icon\b/, // icon glyph in a fixed box
  /__chev\b|__check\b|__play\b|__plus\b/, // chevron, tick, play and plus icons
  /tm-cover__letter/, // decorative letter on a cover picture
  /tm-acct__avatar/, // avatar initial in a fixed circle
];

function pxFontSizes(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const found = [];
  for (const m of clean.matchAll(/font-size:\s*([0-9.]+)px/g)) {
    const open = clean.lastIndexOf("{", m.index);
    const close = clean.lastIndexOf("}", open);
    const selector = clean.slice(close + 1, open).replace(/\s+/g, " ").trim();
    found.push({ selector, px: m[1], line: clean.slice(0, m.index).split("\n").length });
  }
  return found;
}

describe("typography (T-1)", () => {
  it("sizes text in CSS with the typography tokens, not px", () => {
    const fixed = [];
    for (const path of walk(SRC, [".css"])) {
      for (const { selector, px, line } of pxFontSizes(readFileSync(path, "utf8"))) {
        if (!NOT_TEXT.some((re) => re.test(selector))) fixed.push(`${rel(path)}:${line} ${selector} ${px}px`);
      }
    }
    expect(fixed).toEqual([]);
  });

  it("keeps no text size in a px variable or a keyword (they ignore the Text size setting)", () => {
    const fixed = [];
    for (const path of walk(SRC, [".css"])) {
      const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const m of css.matchAll(/--[\w-]*(?:font|text)[\w-]*:\s*[0-9.]+px/g)) fixed.push(`${rel(path)}: ${m[0]}`);
      for (const m of css.matchAll(/font-size:\s*(?:xx?-small|small|medium|large|xx?-large|xxx-large|smaller|larger)\b/g)) fixed.push(`${rel(path)}: ${m[0]}`);
    }
    expect(fixed).toEqual([]);
  });

  it("sizes text in inline styles with the typography tokens, not px", () => {
    // Allowed: icons (antd's *Outlined/*Filled components), the phone switch's antd token, the
    // header's menu icon, the span that only holds a menu icon, and the icon-only bell button.
    const allowed = {
      "components/Layout/Layout.jsx": 1,
      "components/Layout/Header.jsx": 1,
      "components/ui/UserMenu.jsx": 1,
      "components/ui/NotificationsPanel.jsx": 1,
    };
    const fixed = [];
    for (const path of walk(SRC, [".jsx", ".js"])) {
      const text = readFileSync(path, "utf8");
      let left = allowed[rel(path)] || 0;
      for (const m of text.matchAll(/fontSize:\s*(?:"[0-9.]+px"|'[0-9.]+px'|[0-9.]+\b)/g)) {
        const element = text.slice(text.lastIndexOf("<", m.index), m.index);
        const between = element.slice(element.indexOf(" ") + 1);
        const onIcon = /^<[A-Z]\w*(Outlined|Filled|TwoTone)\b/.test(element) && !/valueStyle|<\w|\/>/.test(between);
        if (onIcon) continue;
        if (left > 0) {
          left -= 1;
          continue;
        }
        fixed.push(`${rel(path)}:${text.slice(0, m.index).split("\n").length} ${m[0]}`);
      }
    }
    expect(fixed).toEqual([]);
  });

  it("defines every typography token it uses, in rem", () => {
    const defined = new Map(
      [...readFileSync(join(SRC, "theme/typography.css"), "utf8").matchAll(/--tm-(font-[0-9]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
    );
    for (const [name, value] of defined) {
      expect(value, name).toMatch(/^[0-9.]+rem$/);
      // The number in the name is the px size at a 16 px root.
      expect(parseFloat(value) * 16, name).toBe(Number(name.split("-")[1]));
    }
    const used = new Set();
    for (const path of walk(SRC, [".css", ".jsx", ".js"])) {
      for (const m of readFileSync(path, "utf8").matchAll(/var\(--tm-(font-[0-9]+)\)/g)) used.add(m[1]);
    }
    expect([...used].filter((name) => !defined.has(name))).toEqual([]);
  });
});
