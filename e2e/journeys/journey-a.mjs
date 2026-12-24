/* eslint-env node */
// Journey A: a returning person starts a conversation with their saved setup.
// One primary action on Home, no first-time questions, one press; then the microphone's state is
// written on the screen and it is off until the person turns it on, the other person's words are
// readable, and a typed reply is spoken once.
// Usage: node journey-a.mjs <webUrl> <outDir>
import path from "node:path";
import { axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("A", OUT);
const { record, finish } = recorder;
const SETUP = { role: "primary", mode: "same_device", plainLanguage: true, location: null };
const THEIR_WORDS = "Your table will be ready in about ten minutes. Would you like to wait inside or outside?";
const REPLY = "Outside, please. Thank you.";

const browser = await launch();
try {
  await Promise.all([[390, 844], [1440, 900]].map(async ([width, height]) => {
    const server = makeServer({ preferences: returningPerson() });
    const { context, page } = await openPerson(browser, { width, height, server, lastSetup: SETUP });
    await goto(page, WEB, "/dashboard", ".tm-first__primary");
    await page.waitForTimeout(800); // rows that load after the first screen

    const main = await page.locator("button.ant-btn-primary:visible").allInnerTexts();
    record(width, "Home has one primary action, Start a conversation", main.length === 1 && main[0].trim() === "Start a conversation", main.join(" | "));
    record(width, "no first-time questions for a returning person", (await page.getByText("Make Home yours").count()) === 0);
    const start = page.getByRole("button", { name: "Start a conversation" });
    const box = await start.boundingBox();
    record(width, "the action is on the first screen, without scrolling", box && box.y + box.height <= height, JSON.stringify(box));
    const homeAxe = await axe(page);
    record(width, "Home: no axe-core WCAG A/AA violation", homeAxe.length === 0, axeText(homeAxe));
    await page.screenshot({ path: path.join(OUT, `A-home-${width}.png`) });

    await start.click();
    await page.waitForSelector(".conv-captions");
    record(width, "one press opens the conversation", new URL(page.url()).pathname === "/conversation/c1", page.url());
    const body = server.created[0];
    record(width, "started once, with the saved setup", server.created.length === 1 && body.owner_role === "primary" && body.mode === "same_device" && body.settings?.plain_language === true, JSON.stringify(server.created));

    const listen = page.getByRole("switch", { name: "Listen to speech" });
    await listen.waitFor();
    const started = () => page.evaluate(() => window.__tmRecognition.started);
    record(width, "the microphone is off until the person turns it on", (await listen.getAttribute("aria-checked")) === "false" && (await started()) === 0);
    record(width, "and the screen says so in words", await page.getByText("The microphone starts only when you tap.").isVisible().catch(() => false));
    await page.getByRole("button", { name: "Start listening" }).click();
    await page.waitForTimeout(300);
    record(width, "one press starts it, and the words change", (await listen.getAttribute("aria-checked")) === "true" && (await started()) > 0 && (await page.getByText("Listening to speech on this device").isVisible()));

    server.say(1, "Hello, welcome.");
    server.say(2, THEIR_WORDS);
    const words = page.locator(".conv-caption .conv-text").last();
    await page.getByText(THEIR_WORDS).first().waitFor();
    await page.waitForTimeout(400);
    const seen = await words.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const box = el.closest(".conv-captions").getBoundingClientRect();
      return { font: parseFloat(getComputedStyle(el).fontSize), inside: r.top >= box.top - 1 && r.bottom <= Math.min(box.bottom, innerHeight) + 1 };
    });
    record(width, "the newest words are whole on the screen, at 20 px or larger", seen.inside && seen.font >= 20, JSON.stringify(seen));
    record(width, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, width, "no text is cut off", page);
    const convAxe = await axe(page);
    record(width, "Conversation: no axe-core WCAG A/AA violation", convAxe.length === 0, axeText(convAxe));

    const reply = page.getByRole("textbox", { name: "Type what you want to say" });
    await reply.fill(REPLY);
    const confirms = () => server.sent.filter((m) => m.type === "speak.confirm");
    record(width, "typing sends nothing to be spoken", confirms().length === 0);
    await page.getByRole("button", { name: "Speak", exact: true }).click();
    await page.locator(".conv-caption").filter({ hasText: REPLY }).waitFor();
    record(width, "Speak sends the reply once, as typed", confirms().length === 1 && confirms()[0].payload.text === REPLY, JSON.stringify(confirms().map((m) => m.payload)));
    record(width, "the box is empty and ready for the next reply", (await reply.inputValue()) === "" && (await reply.evaluate((el) => el === document.activeElement)));
    await page.screenshot({ path: path.join(OUT, `A-conversation-${width}.png`) });
    await context.close();
  }));
} finally {
  await browser.close();
}
process.exit(finish());
