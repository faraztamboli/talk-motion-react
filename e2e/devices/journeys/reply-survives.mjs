/* eslint-env node */
// A typed reply survives a connection that dies (REVIEW-R68, R68-W1; checklist P-1 and D-7), with
// offline_mode on and off.
import { defineJourney } from "../journey.mjs";

const REPLY = "I need a moment, please. I am still typing.";
const THEIRS = "Good morning. How can I help you today?";
const NEXT = "Of course. Take your time.";

const about = {
  items: ["P-1", "D-7"],
  notCovered: "The connection is cut by the stand-in server, not by a real network going away; no voice is heard; a finger, a real keyboard and the phone going to sleep are not part of this.",
  needs: "stand-in",
  why: "only the stand-in server can lose a connection without a sign",
};

export default defineJourney({
  name: "reply-survives",
  flags: { workspace: true },
  variants: [{ id: "flag-off", flags: { offline_mode: false } }, { id: "flag-on", flags: { offline_mode: true } }],
  parts: [
    { id: "opens", title: "the conversation opens, and the other person's words can be read", ...about },
    { id: "words-in-sight", title: "while the person types, the other person's first words can be seen, also with an on-screen keyboard open", ...about },
    { id: "told", title: "when the connection dies during Speak, the words stay on the screen and the page says they are not said yet", ...about },
    { id: "told-in-sight", title: "that they are not said yet stands on the typing box and can be seen where the person is, also with an on-screen keyboard open", ...about },
    { id: "not-lost", title: "when the connection is found to be gone, the words are still there and the page says they may not have been said", ...about },
    { id: "not-lost-in-sight", title: "that they may not have been said can be seen in the same place, and a press on it leads to the whole notice", ...about },
    { id: "once", title: "connected again, the reply is said once, and the notice goes away", ...about },
    { id: "quiet", title: "after that it is not said a second time", ...about },
    { id: "still-followed", title: "nobody scrolled: the other person's words stayed in sight, their next ones come into sight by themselves, and so is the typing box", ...about },
  ],
  open: {
    // a server that confirms each message and says where its sound went, as the WP15 one does
    prepare: (server) => Object.assign(server, { answers: true, remembers: true, sounds: true }),
  },
  async play({ page, site, step, done, appears, goes, inSight, typeIn, quiet, visit }) {
    const { server } = site;
    const words = page.getByText(REPLY, { exact: true });
    const box = page.getByRole("textbox", { name: "Type what you want to say" });
    const notice = (start) => page.getByRole(/^Still/.test(start) ? "status" : "alert").filter({ hasText: start }).filter({ hasText: REPLY });
    const line = (start) => page.getByRole("button", { name: new RegExp(`^${start}`) }).filter({ hasText: REPLY });
    const warning = page.getByRole("alert").filter({ hasText: REPLY });
    const said = () => server.spoken.filter((u) => u.text === REPLY).length;
    const played = () => server.played.filter((text) => text === REPLY).length;

    await step("Open the conversation", () => visit("/conversation/c1", box));
    await appears(page.getByText("You: Online"));
    await step("The other person speaks", async () => server.say(1, THEIRS));
    await done("opens", await appears(page.getByText(THEIRS, { exact: true })));

    await typeIn(box);
    await done("words-in-sight", (await inSight(page.getByText(THEIRS, { exact: true }))) && (await inSight(box)), "they are off the screen, or the typing box is");
    await step("Type a reply", () => box.fill(REPLY));
    // It cannot come back before the journey says so: on a busy computer the page would otherwise have
    // connected again and said the reply before the next look at it.
    await step("The connection dies without a sign", async () => {
      server.deafen("lost");
      server.socketDown = true;
    });
    await step("Press Speak", () => page.getByRole("button", { name: "Speak", exact: true }).click());
    // Both are looked at before a picture is taken: three and a half seconds later the page knows more, and says so.
    const told = await appears(notice("Still sending. Not said yet."));
    await typeIn(box);
    const toldThere = (await inSight(line("Still sending. Not said yet."))) && (await inSight(box));
    await done("told", told, "no notice that the words are not said yet");
    await done("told-in-sight", toldThere, "it is off the screen, or the typing box is");

    await step("The page finds out that the connection is gone", async () => {});
    await done("not-lost", (await appears(notice("This may not have been said."))) && said() === 0, `no notice, or it was said ${said()} times`);
    // The keyboard is left as it is: with offline_mode off the text box is switched off by now, under it.
    const seenThere = (await inSight(line("This may not have been said."))) && (await inSight(box));
    await step("Press the line on the typing box", () => line("This may not have been said.").click());
    const reached = await notice("This may not have been said.").first().evaluate((el) => el === document.activeElement);
    const whole = await inSight(notice("This may not have been said."));
    // The way back to typing: the box, or at least the line on it, is still on the screen.
    const boxLeft = await inSight(box);
    const theirsThere = await inSight(page.getByText(THEIRS, { exact: true }));
    await done("not-lost-in-sight", seenThere && reached && whole && boxLeft, `in sight: ${seenThere}; the notice was reached: ${reached}; the whole notice can be seen: ${whole}; the typing box after that: ${boxLeft}`);

    await step("The connection comes back", async () => { server.socketDown = false; });
    await appears(page.getByText("You: Online"));
    // Back in time, the page says it by itself; later, it asks the person. Either is right.
    const again = page.getByRole("button", { name: /^Say it (now|again)$/ });
    await Promise.race([appears(again), goes(warning)]);
    if (said() === 0 && (await again.count())) await step("Press the button to say it", () => again.first().click());
    const gone = await goes(warning);
    await done("once", gone && said() === 1 && played() === 1 && (await appears(words)), `said ${said()} times, its sound sent ${played()} times; notice gone: ${gone}`);

    await step("Wait", quiet);
    await done("quiet", said() === 1 && played() === 1, `said ${said()} times, its sound sent ${played()} times`);

    await step("The other person speaks again", async () => server.say(9001, NEXT));
    const nextThere = await inSight(page.getByText(NEXT, { exact: true }));
    const boxThere = await inSight(box);
    const asked = await page.getByRole("button", { name: /^(Jump to the latest caption|New caption)/ }).count();
    await done("still-followed", theirsThere && nextThere && boxThere && !asked, `in sight: the first words ${theirsThere}, the next ${nextThere}, the typing box ${boxThere}; asked to jump: ${asked > 0}`);
  },
});
