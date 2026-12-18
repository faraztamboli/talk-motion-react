// Writes src/theme/tokens.css from src/theme/tokens.js. Run from the repository root:
//   node scripts/gen-theme-css.mjs
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const root = process.argv[2] || process.cwd();
const { themeStylesheet } = await import(pathToFileURL(root + "/src/theme/tokens.js").href);
const header = "/* Generated from src/theme/tokens.js (themeStylesheet). Do not edit: change tokens.js and\n * regenerate with: node scripts/gen-theme-css.mjs. themeCss.test.js fails when they differ. */\n\n";
writeFileSync(root + "/src/theme/tokens.css", header + themeStylesheet() + "\n");
