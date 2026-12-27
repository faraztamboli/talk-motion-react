/* eslint-env node */
// A sign that was not recognised (Deaf-first WP16, flag sign_screen; journey E): it keeps its
// place, nothing is put in for it, the person corrects it, signs it again or skips it, and nothing
// is said without a tap, although this person has turned automatic speech on.
import { defineJourney } from "../journey.mjs";

const LABELS = ["hello", "no", "food", "water", "go", "dad"];
const HELLO = [["hello", 0.93]];
const FOOD = [["food", 0.88]];
const NO = [["no", 0.9]];
// Pictures a second. Below it the hand is still moving when a person would long have pressed the button,
// and the page rightly drops that movement: the journey would test the device's speed. An Android
// emulator without a graphics card gave 0.6.
const SLOWEST = 10;
const MISSED = [["no", 0.21], ["go", 0.14], ["dad", 0.09]];

const about = {
  items: [],
  notCovered: "The hand tracker, the sign model and the camera's picture are stand-ins: nobody signed, and nothing here says how often a sign is recognised. A real camera, a finger, a screen reader and whether signers understand the words are not part of this.",
  needs: "stand-in",
  why: "it needs the build in which the hand tracker and the sign model are stand-ins, which staging does not serve",
};

export default defineJourney({
  name: "unrecognised-sign",
  build: "signs",
  flags: { workspace: true, sign_input: true, sign_screen: true },
  parts: [
    { id: "keeps-place", title: "the sign keeps its place between the others, and the page says that it was not recognised", ...about },
    { id: "nothing-put-in", title: "the close guesses are offered as guesses, and none is put into the sentence", ...about },
    { id: "waits", title: "with the hands lowered the sentence is not finished and nothing is said", ...about },
    { id: "corrected", title: "a guess the person chooses goes into that place", ...about },
    { id: "corrected-waits", title: "the corrected sentence waits for a tap", ...about },
    { id: "way-to-button", title: "the hand on its way to a button is not read as a sign, and does not take the place", ...about },
    { id: "signed-again", title: "signed again, at once on coming back into the picture, it goes into the same place", ...about },
    { id: "signed-again-waits", title: "that sentence waits for a tap too", ...about },
    { id: "comes-in", title: "the hands were down when “Sign it again” was pressed, and come back in a straight line: even with a clear answer ready it is not read, it does not take the place, and the page says so", ...about },
    { id: "comes-in-again", title: "the same a second time: the words are still there, each try was announced once in the page's live region, and both ways out can be used", ...about },
    { id: "comes-in-signed", title: "the sign made after that goes into the place", ...about },
    { id: "skipped", title: "skipped, the draft says that a sign is left out", ...about },
    { id: "skipped-waits", title: "that sentence waits for a tap too", ...about },
    { id: "said", title: "after the tap exactly those words are said, once", ...about },
  ],
  open: {
    seed: { storage: { tm_e2e_camera: "drawn" } },
    server: {
      signModels: [{
        kind: "signs", version: "stand-in", format: "onnx", url: "/none.onnx", sha256: "none", labels: LABELS,
        input: { name: "features", feature_spec: "is1", features: 145, max_frames: 128 },
        output: { name: "probs", decoder: "softmax" }, thresholds: { firm: 0.65, tentative: 0.35 },
      }],
    },
    prepare: (server) => Object.assign(server, { answers: true, sounds: true }),
  },
  async play({ page, site, step, done, appears, goes, quiet, visit, cannotHere }) {
    const { server } = site;
    const tray = page.getByRole("region", { name: "Sign to speak" });
    const sentence = (words) => tray.getByLabel("Sentence so far").filter({ hasText: words });
    const question = tray.getByRole("region", { name: "A sign that was not recognised" });
    const press = (name) => tray.getByRole("button", { name, exact: true }).first().click();
    const draft = (words) => tray.getByText(words, { exact: true });
    /** The hand does this, and the camera has shown all of it: a person presses when they have signed. */
    const hand = (words, act, arg) => step(words, async () => {
      await page.evaluate(act, arg);
      await page.waitForFunction(() => window.__tmSign.pictures.length === 0, null, { timeout: 30000 });
    });
    const sign = (words, list) => hand(words, (all) => all.forEach((one) => window.__tmSign.sign(one)), list);
    /** How many pictures a second this device takes from the drawn camera, over 20 pictures or ten seconds. */
    const pace = () => page.evaluate(() => new Promise((resolve) => {
      const { pictures } = window.__tmSign;
      for (let i = 0; i < 40; i += 1) pictures.push(null); // no hands: nothing that could be a sign
      const all = pictures.length;
      const start = performance.now();
      let first = null;
      const look = () => {
        const at = performance.now();
        const used = all - pictures.length;
        if (!first && used > 0) first = { at, used };
        if (first && (used - first.used >= 20 || at - first.at > 10000)) resolve((1000 * (used - first.used)) / (at - first.at));
        else if (at - start > 60000) resolve(0);
        else setTimeout(look, 50);
      };
      look();
    }));
    const silent = async () => {
      await quiet();
      await quiet(); // longer than the countdown of automatic speech
      return server.spoken.length === 0;
    };
    const said = () => server.spoken.map((u) => u.text).join(" | ");
    const missing = async () => {
      await sign("Sign three signs; the middle one is not recognised", [HELLO, MISSED, FOOD]);
      return appears(sentence(/hello.*not recognised.*food/s));
    };

    await step("Open the conversation", () => visit("/conversation/c1", page.getByText("Signs", { exact: true })));
    await step("Choose Signs", () => page.getByText("Signs", { exact: true }).first().click());
    await step("Turn on speaking automatically", async () => {
      await appears(tray);
      await tray.getByRole("switch").first().click();
    });
    await step("Start the camera", () => press("Start camera"));
    await appears(tray.getByRole("button", { name: "Stop camera" }));
    const speed = await pace();
    if (speed < SLOWEST) cannotHere(`this device takes ${speed.toFixed(1)} pictures a second from the drawn camera; the journey needs ${SLOWEST}`);

    const kept = await missing();
    await done("keeps-place", kept && (await appears(question.getByText("I didn't recognise that sign."))) && (await appears(question.getByText(/It comes after .hello./))), "its place or the words about it are not there");
    await done("nothing-put-in", (await appears(question.getByText("Was it one of these? They are guesses."))) && (await sentence(/\bno\b(?!t)/).count()) === 0, "a guess is in the sentence, or the guesses are not called guesses");
    await hand("Lower the hands", () => window.__tmSign.lower());
    await done("waits", (await silent()) && (await tray.getByText("Ready to say").count()) === 0 && (await question.count()) === 1, `said: ${said()}`);

    await step("Choose the guess “no”", () => question.getByRole("button", { name: "no", exact: true }).click());
    await done("corrected", (await appears(sentence(/hello.*no.*food/s))) && (await goes(question)), "the guess is not in the place");
    await step("Done signing", () => press("Done signing"));
    await done("corrected-waits", (await appears(draft("hello no food"))) && (await silent()), `said: ${said()}`);
    await step("Not this", () => press("Not this"));

    await missing();
    const asked = () => page.evaluate(() => window.__tmSign.asked);
    const before = await asked();
    await step("The hand goes to the button, and is still moving when it is pressed", async () => {
      await page.evaluate(() => window.__tmSign.reach());
      await appears(tray.getByText("Signing…"));
    });
    await step("Choose Sign it again", () => question.getByRole("button", { name: "Sign it again" }).click());
    const ready = await appears(question.getByText("Sign it now. It goes in the same place."));
    await done("way-to-button", ready && (await asked()) === before && (await appears(sentence(/hello.*not recognised.*food/s))), "a movement was read as a sign, or the page does not say when to sign");
    await hand("Come back into the picture and sign it at once", (one) => window.__tmSign.sign(one, { bent: true }), NO);
    await done("signed-again", (await goes(question)) && (await appears(sentence(/hello.*no.*food/s))), "it is not in its place");
    await step("Done signing", () => press("Done signing"));
    await done("signed-again-waits", (await appears(draft("hello no food"))) && (await silent()), `said: ${said()}`);
    await step("Not this", () => press("Not this"));

    await missing();
    await hand("Lower the hands", () => window.__tmSign.lower());
    await quiet();
    const beforeIn = await asked();
    await step("Choose Sign it again", () => question.getByRole("button", { name: "Sign it again" }).click());
    await appears(question.getByText("Sign it now. It goes in the same place."));
    // Every text the live region gets from now on: what a screen reader is given to read out.
    await question.getByRole("status").evaluate((el) => {
      window.__tmAnnounced = [];
      new MutationObserver(() => el.textContent && window.__tmAnnounced.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
    });
    await sign("Move in a straight line from outside the picture; the model would call it a clear “no”", [NO]);
    const told = await appears(question.getByText(/I only saw your hand come into the picture/));
    await done("comes-in", told && (await asked()) === beforeIn && (await appears(sentence(/hello.*not recognised.*food/s))), "the way in was read as a sign, took the place, or was not mentioned");
    await hand("Lower the hands again", () => window.__tmSign.lower());
    await quiet();
    await hand("Move in the same way once more", () => window.__tmSign.sign());
    await quiet();
    const announced = await page.evaluate(() => window.__tmAnnounced);
    await done("comes-in-again", announced.length === 2 && announced.every((words) => /not read as a sign/.test(words))
      && (await appears(question.getByText(/I only saw your hand come into the picture/)))
      && (await question.getByRole("button", { name: /^(Leave it out|Don't sign it again)$/, disabled: false }).count()) === 2
      && (await asked()) === beforeIn, `announced: ${JSON.stringify(announced)}`);
    await hand("Rest, and make the same movement", () => window.__tmSign.sign());
    await done("comes-in-signed", (await goes(question)) && (await appears(sentence(/hello.*no.*food/s))), "it is not in its place");
    await step("Done signing", () => press("Done signing"));
    await appears(draft("hello no food"));
    await step("Not this", () => press("Not this"));

    await missing();
    await step("Choose Leave it out", () => question.getByRole("button", { name: "Leave it out" }).click());
    await goes(question);
    await step("Done signing", () => press("Done signing"));
    await done("skipped", (await appears(draft("hello food"))) && (await appears(tray.getByText("A sign that was not recognised is left out here"))), "the draft does not say that a sign is left out");
    await done("skipped-waits", await silent(), `said: ${said()}`);
    await step("Press Speak", () => press("Speak"));
    await quiet();
    await done("said", said() === "hello food", `said: ${said()}`);
  },
});
