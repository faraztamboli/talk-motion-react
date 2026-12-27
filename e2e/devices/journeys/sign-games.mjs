/* eslint-env node */
// Games without a clock (Deaf-first WP20, flag games): a sign to guess, a word to read from the
// avatar's hand, "show me" at any time, and nothing sent.
import { defineJourney } from "../journey.mjs";

const about = {
  items: [],
  notCovered: "The signs' videos are a drawing: nothing here says that a sign, or a letter of the avatar, is right or can be read. A finger, a screen reader and whether people like to play are not part of this.",
  needs: "stand-in",
  why: "the sign videos come from the classic service, which does not run in staging",
};

export default defineJourney({
  name: "sign-games",
  flags: { games: true },
  parts: [
    { id: "list", title: "the list says that there is no clock and no score, and who checked the signs", ...about },
    { id: "asked", title: "a sign is shown and its word is not", ...about },
    { id: "right", title: "the right word is said to be right", ...about },
    { id: "show-me", title: "show me tells the word and is not a mistake", ...about },
    { id: "end", title: "stopping early ends without a score", ...about },
    { id: "spelled", title: "the avatar spells, slowly, and says that it is computer-made", ...about },
    { id: "letters", title: "after the answer the letters are written out", ...about },
  ],
  open: { server: { learn: true } },
  async play({ page, site, step, done, appears, visit }) {
    const { learn } = site.server;
    const press = (name) => page.getByRole("button", { name, exact: true }).click();
    const video = page.locator("video");
    const word = async () => new URL(await video.evaluate((v) => v.src)).searchParams.get("sign");
    const counted = () => page.getByText(/\d+ ?%|\d+ (of|\/) \d+|score:|points/i).count();
    const guess = page.getByRole("link", { name: "Play: Guess the sign" });

    await step("Open Sign games", () => visit("/learn/games", guess));
    await done("list", (await appears(page.getByText(/no clock and no score/))) && (await appears(page.getByText(/no sign reviewer has checked them/))));

    await step("Press Play: Guess the sign", () => guess.click());
    const choices = page.getByRole("group", { name: "Which sign is this?" }).getByRole("button");
    const asked = (await appears(choices.first())) && (await appears(page.getByLabel("Sign video", { exact: true })));
    await done("asked", asked && (await choices.count()) === 4 && (await page.getByText(/this is:/i).count()) === 0);

    const first = await word();
    await step("Press the right word", () => press(first));
    await done("right", await appears(page.getByText(`Yes, this is: ${first}`)));

    await step("Press Next", () => press("Next"));
    await appears(choices.first());
    const second = await word();
    await step("Press I'm not sure: show me", () => press("I'm not sure: show me"));
    await done("show-me", second !== first && (await appears(page.getByText(`This is: ${second}`))) && (await page.getByText(/you chose/).count()) === 0);

    await step("Press Stop here", () => press("Stop here"));
    const again = await appears(page.getByText(`You may want to look at these again: ${second}`));
    await done("end", again && (await counted()) === 0 && learn.practised.length === 0 && learn.places.length === 0);

    const spelling = page.getByRole("heading", { name: "Which word is spelled here?" });
    await step("Open Read the spelling", () => visit("/learn/games/read-the-spelling", spelling));
    const button = page.getByRole("button", { name: /^(Spell the word|Stop)$/ });
    await appears(button);
    // The letters are a file of some megabytes; the button can be pressed when they are there.
    let ready = false;
    for (let tries = 0; tries < 200 && !ready; tries += 1) {
      ready = await button.evaluate((b) => !b.disabled);
      if (!ready) await new Promise((r) => { setTimeout(r, 300); });
    }
    const slow = await page.getByRole("radio", { name: "Slow", exact: true }).evaluate((r) => r.checked);
    await done("spelled", ready && slow && (await appears(page.locator(".game-stage canvas"))) && (await appears(page.getByText(/computer-made, may contain mistakes/))), `ready ${ready}, slow ${slow}`);

    await step("Press I'm not sure: show me", () => press("I'm not sure: show me"));
    const told = page.getByText(/^This is: /);
    const there = await appears(told);
    const text = there ? await told.evaluate((p) => p.innerText) : "";
    const answer = text.match(/This is: ([a-z]+)/)?.[1] || "?";
    await done("letters", there && text.includes([...answer].join(" - ").toUpperCase()), text);
  },
});
