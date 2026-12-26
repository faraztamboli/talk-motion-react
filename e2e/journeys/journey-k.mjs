/* eslint-env node */
// Journey K: "make captions bigger" in the search box opens the caption-size setting; the choice
// changes the captions, is saved to the account and is still there after a reload and in a
// conversation. Words for things TalkMotion does not have find nothing, and with the settings page
// switched off the search does not offer it.
// Usage: node journey-k.mjs <webUrl> <outDir>
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, returningPerson } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const { record, note, finish } = makeRecorder("K", OUT);
const SETUP = { role: "primary", mode: "same_device", plainLanguage: false, location: null };
// Things TalkMotion does not do. (A registry test holds the same three to "nothing".)
const NOT_BUILT = ["order a pizza", "book a flight to paris", "call an ambulance for me"];

async function openSearch(page, phone) {
  if (phone) await page.click(".tm-launcher-btn");
  else await page.keyboard.press("Control+K");
  const box = page.getByRole("combobox", { name: "Say what you need, in your own words" });
  await box.waitFor();
  return box;
}

async function captionPx(page, server) {
  await goto(page, WEB, "/dashboard", ".tm-first__primary");
  await page.getByRole("button", { name: "Start a conversation" }).click();
  await page.waitForSelector(".conv-captions");
  await page.waitForTimeout(500);
  server.say(1, "Please take a seat.");
  const words = page.locator(".conv-caption .conv-text").last();
  await words.waitFor();
  return words.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
}

const browser = await launch();
try {
  await Promise.all([[390, 844], [1440, 900]].map(async ([width, height]) => {
    const phone = width < 768;
    const server = makeServer({ preferences: returningPerson() });
    const { context, page } = await openPerson(browser, { width, height, server, lastSetup: SETUP });
    const before = await captionPx(page, server);

    await goto(page, WEB, "/dashboard", ".tm-launcher-btn");
    const box = await openSearch(page, phone);
    const searchAxe = await axe(page);
    record(width, "Search: no axe-core WCAG A/AA violation", searchAxe.length === 0, axeText(searchAxe));
    await box.fill("make captions bigger");
    const first = page.getByRole("option").first();
    await first.waitFor();
    record(width, "the first result is the caption size", /caption size/i.test(await first.innerText()), (await first.innerText()).replace(/\s+/g, " "));
    await page.screenshot({ path: path.join(OUT, `K-search-${width}.png`) });
    await box.press("Enter");
    // Focus reaches the setting when its page has loaded and drawn; how long that takes depends
    // on the machine (REVIEW-R66 measured about 1.3 s where a fixed 0.8 s was waited). This waits
    // for it to happen, and says how long it took; the check still fails when it never does.
    const pressed = Date.now();
    await page.waitForFunction(() => location.pathname + location.hash === "/me/accessibility#caption-size" && document.activeElement?.id === "caption-size", null, { timeout: 10000 }).catch(() => {});
    const took = Date.now() - pressed;
    const at = new URL(page.url());
    const opened = record(width, "Enter opens that setting, with focus on it", at.pathname + at.hash === "/me/accessibility#caption-size" && (await page.evaluate(() => document.activeElement?.id)) === "caption-size", `${at.pathname + at.hash} after ${took} ms`);
    if (opened && took > 2000) note(width, "focus reached the setting slowly", `${took} ms after Enter`);
    if (!opened) await goto(page, WEB, "/me/accessibility#caption-size", "h1.tm-a11y__title");

    const setting = page.getByRole("region", { name: "Caption size", exact: true });
    await setting.getByText("Extra large", { exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForTimeout(1500); // the store waits 800 ms before sending
    record(width, "Save keeps it in the account", server.preferences?.accessibility?.caption_size === "xl", JSON.stringify(server.preferences?.accessibility));
    const settingsAxe = await axe(page);
    record(width, "Accessibility settings: no axe-core WCAG A/AA violation", settingsAxe.length === 0, axeText(settingsAxe));
    await page.reload({ waitUntil: "domcontentloaded" });
    await setting.waitFor();
    record(width, "after a reload it is still Extra large", (await setting.locator(".ant-radio-button-wrapper-checked").innerText()).trim() === "Extra large");
    const after = await captionPx(page, server);
    record(width, "captions in a conversation are larger than before", after > before, `${before} px -> ${after} px`);
    await page.screenshot({ path: path.join(OUT, `K-conversation-${width}.png`) });

    await goto(page, WEB, "/dashboard", ".tm-launcher-btn");
    const again = await openSearch(page, phone);
    for (const words of NOT_BUILT) {
      await again.fill(words);
      await page.waitForTimeout(150);
      const offered = await page.getByRole("option").allInnerTexts();
      record(width, `"${words}" is not answered with something else`, offered.length === 0 && (await page.getByText("Nothing matches.").isVisible()), offered.join(" | ").replace(/\s+/g, " "));
    }
    await context.close();
  }));

  // With the settings page switched off, the search leads to the control in the conversation.
  const flags = { ...FLAGS, preferences: false };
  const server = makeServer({ flags });
  server.flags = flags;
  const { context, page } = await openPerson(browser, { width: 1440, height: 900, server, lastSetup: SETUP });
  await goto(page, WEB, "/dashboard", ".tm-launcher-btn");
  const box = await openSearch(page, false);
  await box.fill("make captions bigger");
  await box.press("Enter");
  const told = await page.locator(".ant-message-notice, .ant-notification-notice").filter({ hasText: "use Text size at the top" }).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
  record("settings off", "the search does not lead to a page that is switched off", new URL(page.url()).pathname === "/conversation", page.url());
  record("settings off", "and says where the size is", told);
  await context.close();
} finally {
  await browser.close();
}
process.exit(finish());
