/* eslint-env node */
// A lesson of signs is started, left, and gone on with later (Deaf-first WP19, flag lesson_player;
// program journey G: no more than two presses to be back, and the place is kept).
import { defineJourney } from "../journey.mjs";

const about = {
  items: [],
  notCovered: "The signs' videos are a drawing: nothing here says that a sign is right or can be learned from it. A finger, a real camera, a screen reader and whether people find the lesson useful are not part of this.",
  needs: "stand-in",
  why: "the sign videos come from the classic service, which does not run in staging",
};

export default defineJourney({
  name: "lesson-later",
  flags: { lesson_player: true },
  parts: [
    { id: "started", title: "a lesson starts at its first sign, with one press", ...about },
    { id: "slow", title: "the sign can be shown very slowly", ...about },
    { id: "large", title: "the large picture has its buttons on the screen", ...about },
    { id: "small-again", title: "closing it leads back to the button it was opened with", ...about },
    { id: "next", title: "the next sign is still slow, and the place is kept", ...about },
    { id: "later", title: "later, one press on Learn signs at home goes on at the same sign", ...about },
    { id: "said", title: "saying how it went keeps that and goes on", ...about },
    { id: "end", title: "the end repeats what the person said, without a score", ...about },
  ],
  open: { server: { learn: true } },
  async play({ page, site, step, done, appears, goes, visit }) {
    const { learn } = site.server;
    const press = (name) => page.getByRole("button", { name, exact: true }).click();
    const sign = (word) => page.getByRole("heading", { level: 2, name: word, exact: true });
    const video = (word) => page.getByLabel(`Sign video: ${word}`);
    const speed = (word) => video(word).evaluate((v) => v.playbackRate);
    const at = () => JSON.stringify(learn.places[0] || null);
    const start = page.getByRole("link", { name: "Start the lesson: Mealtime" });

    await step("Open Learn signs at home", () => visit("/learn", start));
    await step("Press Start the lesson", () => start.click());
    await done("started", (await appears(sign("milk"))) && (await appears(page.getByText("Sign 1 of 3"))) && (await appears(video("milk"))));

    await step("Choose Very slow", () => page.getByText("Very slow", { exact: true }).click());
    await done("slow", (await speed("milk")) === 0.25, `speed ${await speed("milk")}`);

    await step("Press Large picture", () => press("Large picture"));
    const large = page.getByRole("dialog", { name: "milk" });
    await appears(large);
    const inView = async (locator) => {
      const [box, size] = [await locator.boundingBox(), page.viewportSize() || (await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })))];
      return Boolean(box) && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width + 1 && box.y + box.height <= size.height + 1;
    };
    // Which of these are on the screen, once the page has stopped moving (at most two seconds).
    const settled = async (locators) => {
      let seen = [];
      for (let tries = 0; tries < 20 && !(seen.length && seen.every(Boolean)); tries += 1) {
        if (tries) await new Promise((r) => { setTimeout(r, 100); });
        seen = await Promise.all(locators.map(inView));
      }
      return seen;
    };
    const names = ["Close", "Mirror the video"];
    const controls = [large.getByRole("button", { name: names[0] }), large.getByText(names[1], { exact: true }), large.getByText("Very slow", { exact: true }), large.getByRole("button", { name: /^(Play|Pause|Play again)$/ })];
    await controls[3].waitFor({ state: "visible" });
    // Once the window has finished opening: all of it is on the screen without scrolling.
    const all = await settled(controls);
    await done("large", all.every(Boolean) && (await speed("milk")) === 0.25, `on the screen: ${all.join(" ")}; speed ${await speed("milk")}`);
    await step("Close it", () => large.getByRole("button", { name: "Close" }).click());
    await goes(large);
    await done("small-again", await appears(page.locator("button:focus").filter({ hasText: "Large picture" })));

    await step("Press Next sign", () => press("Next sign"));
    const next = await appears(sign("more"));
    await done("next", next && (await speed("more")) === 0.25 && learn.places[0]?.word === "more" && learn.practised.length === 0, `kept: ${at()}`);

    const goOn = page.getByRole("link", { name: "Mealtime: sign 2 of 3, more" });
    await step("Open Learn signs at home again, as on another day", () => visit("/learn", goOn));
    await step("Press the lesson to go on with", () => goOn.click());
    await done("later", (await appears(sign("more"))) && (await appears(page.getByText("Sign 2 of 3"))));

    await step("Press Practice again", () => press("Practice again"));
    await done("said", (await appears(sign("hot"))) && JSON.stringify(learn.practised) === '[["more","again"]]', JSON.stringify(learn.practised));
    await step("Press Finish the lesson", () => press("Finish the lesson"));
    const end = await appears(page.getByText("Signs you want to practice again: more"));
    const [wayBack] = await settled([page.getByRole("link", { name: "Back to my signs" })]);
    await done("end", end && wayBack && learn.places[0]?.finished === true && (await page.getByText(/\d+ ?%|\d+ \/ \d+|score/i).count()) === 0, `kept: ${at()}; the way back is on the screen: ${wayBack}`);
  },
});
