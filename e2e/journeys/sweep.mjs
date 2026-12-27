/* eslint-env node */
// Every main page at 320, 375, 390, 430, 768, 900, 1024 and 1440 px: it has a level 1 heading,
// nothing scrolls sideways, no text is cut off and there is no axe-core WCAG 2.2 A/AA violation, at
// every one of those widths. 900 is there because the header has its own layout from 768 to 991 px.
// One screenshot of each page at each width, to be looked at by a person. Pages behind a flag that is
// off are swept with that flag on, and once more in the dark theme at 390 and 1440 px.
// Usage: node sweep.mjs <webUrl> <outDir>
import fs from "node:fs";
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("sweep", OUT);
const { record, finish } = recorder;
const DARK = [390, 1440];
const WIDTHS = [[320, 568], [375, 667], [390, 844], [430, 932], [768, 1024], [900, 1200], [1024, 768], [1440, 900]];
export const PAGES = [
  ["home", "/dashboard", ".tm-first__primary"],
  ["communicate", "/communicate", "h1"],
  ["learning", "/learning", "h1"],
  ["community", "/community", "h1"],
  ["me", "/me", "h1"],
  ["accessibility", "/me/accessibility", "h1.tm-a11y__title"],
  ["start-setup", "/me/start", "h1"],
  ["conversation-setup", "/conversation", "h1"],
  ["conversation", "/conversation/c1", ".conv-captions"],
  ["speaking", "/conversation/speaking", "h1"],
  ["history", "/conversation/history", "h1"],
  ["explain", "/explain", "h1"],
  ["translate", "/converter", "h1"],
  ["library", "/video-subtitles/library", "h1"],
];
/** The same with a flag on: [name, address, what is there when it is ready, flag, options of makeServer]. */
export const FLAGGED = [
  ["dictionary", "/learn/dictionary", "a[href='/learn/dictionary/w-river']", "sign_dictionary", { signs: {} }],
  ["dictionary-word", "/learn/dictionary/w-bank", "video", "sign_dictionary", { signs: {} }],
  ["dictionary-mine", "/learn/dictionary/mine", "h1", "sign_dictionary", { signs: {} }],
  ["dictionary-check", "/learn/dictionary/check", "h1", "sign_dictionary", { signs: { reviewer: true } }],
  ["lesson", "/learn/lesson/mealtime", "video", "lesson_player", { learn: true }],
  ["games", "/learn/games", "a[href^='/learn/games/']", "games", { learn: true }],
  ["game", "/learn/games/read-the-spelling", "h1", "games", { learn: true }],
  ["library-choices", "/video-subtitles/library", "h1", "video_visibility", {}],
  ["video-choices", "/video-subtitles/library/401", "h1", "video_visibility", {}],
  ["community-join", "/community/posts", "form", "community", { community: {} }],
  ["community-posts", "/community/posts", "article", "community", { community: { name: "Dana" } }],
  ["community-answers", "/community/posts/p-sam", "form", "community", { community: { name: "Dana" } }],
  ["community-desk", "/community/moderate", "fieldset", "community", { community: { name: "Dana", moderator: true } }],
];
const shots = path.join(OUT, "sweep");
fs.mkdirSync(shots, { recursive: true });

async function visit(browser, [title, url, selector, flag, options], phone, theme = "light") {
  const name = theme === "dark" ? `${title}-dark` : title;
  const sizes = WIDTHS.filter(([w]) => w < 768 === phone && (theme === "light" || DARK.includes(w)));
  const server = makeServer({ preferences: returningPerson(theme === "dark" ? { theme } : {}), ...(flag ? { flags: { ...FLAGS, [flag]: true } } : {}), ...options });
  const { context, page } = await openPerson(browser, { width: sizes[0][0], height: sizes[0][1], phone, theme, server });
  try {
    await goto(page, WEB, url, selector);
    if (name === "conversation") {
      await page.waitForTimeout(500);
      server.say(1, "Hello. The lift is on the left, after the pharmacy and the cafe. Do you need anything else?");
      await page.locator(".conv-caption .conv-text").first().waitFor();
    }
    await page.waitForTimeout(800);
    const h1 = await page.locator("h1:visible").count();
    record(phone ? "phone" : "wide", `${name}: one level 1 heading`, h1 === 1, `${h1} found`);
    // A page that shows an error is not the page being checked (the simulated server may be wrong).
    const errors = await page.locator(".ant-alert-error:visible, .ant-result-error:visible").allInnerTexts();
    record(phone ? "phone" : "wide", `${name}: the page shows no error`, errors.length === 0, errors.join(" | ").slice(0, 200));
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(350);
      const over = await sideways(page);
      record(width, `${name}: nothing scrolls sideways`, over <= 1, `${over} px`);
      await recordText(recorder, width, `${name}: no text is cut off`, page);
      const broken = await axe(page);
      record(width, `${name}: no axe-core WCAG A/AA violation`, broken.length === 0, axeText(broken));
      await page.screenshot({ path: path.join(shots, `${name}-${width}.png`) });
    }
  } catch (ex) {
    record(phone ? "phone" : "wide", `${name}: the page opens`, false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

const browser = await launch();
try {
  const work = [...PAGES, ...FLAGGED].flatMap((p) => [[p, true], [p, false]]);
  FLAGGED.forEach((p) => work.push([p, true, "dark"], [p, false, "dark"]));
  // Four pages at a time: more makes a busy machine time out instead of finishing sooner.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = work.shift(); next; next = work.shift()) await visit(browser, ...next);
  }));
} finally {
  await browser.close();
}
process.exit(finish());
