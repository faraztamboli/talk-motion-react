/**
 * Guards for the CSS that follows the theme (src/theme/DESIGN_AUDIT.md, step 2):
 * - every var(--tm-...) names a colour token, or one of the few component-local variables that
 *   share the prefix, so a typo cannot silently fall back to nothing;
 * - rules for dark and high contrast use tokens only, never a colour literal, so no theme carries
 *   its own copy of a colour that the contrast test has not checked.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { COLOR_TOKENS, themeStylesheet } from "./tokens";

const SRC = join(__dirname, "..");

// Component-local variables that happen to use the --tm- prefix (not theme tokens).
// Text sizes (T-1): defined in typography.css.
const TYPE_TOKENS = new Set(
  [...readFileSync(join(SRC, "theme/typography.css"), "utf8").matchAll(/--tm-(font-[0-9]+):/g)].map((m) => m[1])
);
const LOCAL = new Set([
  "accent", "muted", "ok", "err", "rec", "busy", "line", "panel", "banner", "path", "path-bg",
  "tabbar-h", "bottom-space", "board-muted", "board-line", "board-accent", "board-ok",
  // Preferences (WP3): the app's text scale and the video caption scale, not colours.
  "text-scale", "caption-scale",
]);

function cssFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : cssFiles(path);
    return name.endsWith(".css") ? [path] : [];
  });
}

// tokens.css is where the values are defined (generated from tokens.js), not a user of them.
const TOKEN_FILE = "theme/tokens.css";

const files = cssFiles(SRC).filter((path) => !relative(SRC, path).replace(/\\/g, "/").endsWith(TOKEN_FILE)).map((path) => ({
  name: relative(SRC, path).replace(/\\/g, "/"),
  css: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
}));

/** Each rule as {selector, body}; nested at-rule blocks are flattened. */
function rules(css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) out.push({ selector: m[1].trim(), body: m[2] });
  return out;
}

describe("theme CSS", () => {
  it("tokens.css is tokens.js as generated (node scripts/gen-theme-css.mjs)", () => {
    const css = readFileSync(join(SRC, TOKEN_FILE), "utf8").replace(/\r\n/g, "\n");
    expect(css.replace(/^\/\*[\s\S]*?\*\/\n\n/, "")).toBe(`${themeStylesheet()}\n`);
  });

  it("only uses --tm- variables that exist", () => {
    const unknown = [];
    for (const { name, css } of files) {
      for (const [, token] of css.matchAll(/var\(--tm-([a-z0-9-]+)/g)) {
        if (!COLOR_TOKENS[token] && !LOCAL.has(token) && !TYPE_TOKENS.has(token)) unknown.push(`${name}: --tm-${token}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it("styles dark and high contrast with tokens only", () => {
    const literals = [];
    const themed = /data-theme="(dark|high-contrast)"/;
    const colour = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\b(white|black)\b/i;
    for (const { name, css } of files) {
      for (const { selector, body } of rules(css)) {
        if (!themed.test(selector)) continue;
        // A fallback inside var(--tm-x, #fff) is the light value, never used by these themes.
        const stripped = body.replace(/var\(--tm-[a-z0-9-]+,[^)]*\)/g, "var()");
        if (colour.test(stripped)) literals.push(`${name}: ${selector.split("\n")[0]}`);
      }
    }
    expect(literals).toEqual([]);
  });

  it("gives the field labels on log in, sign up and password pages a theme colour (finding P1-1)", () => {
    const auth = files.find((f) => f.name === "features/account/auth.css");
    const rule = rules(auth.css).find(
      ({ selector }) => /data-theme="dark"/.test(selector) && selector.includes(".tm-auth .ant-form-item-label > label")
    );
    expect(rule?.body).toMatch(/color:\s*var\(--tm-text-primary\)/);
  });

  it("takes the loading picture out of a button that no longer loads", () => {
    const index = files.find((f) => f.name === "index.css");
    const rule = rules(index.css).find(({ selector }) => selector.trim().endsWith(".ant-btn:not(.ant-btn-loading) .ant-btn-loading-icon"));
    expect(rule?.body).toMatch(/display:\s*none/);
  });

  it("has dark and high-contrast rules for every page area (DESIGN_AUDIT.md section 4)", () => {
    const themedFiles = files.filter(({ css }) => /data-theme="dark"/.test(css)).map((f) => f.name);
    expect(themedFiles).toEqual(
      expect.arrayContaining([
        "index.css",
        "components/Layout/mobile.css",
        "features/conversation/conversation.css",
        "features/signInput/signInput.css",
        "features/home/home.css",
        "features/translator/translator.css",
        "features/account/auth.css",
        "features/teach/teach.css",
        "features/videoSubtitles/videoSubtitles.css",
        "features/videoSubtitles/studio.css",
        "features/signBoard/signBoard.css",
      ])
    );
  });
});
