/* eslint-env node */
// A typed reply survives a connection that dies (REVIEW-R68, R68-W1; checklist P-1 and D-7), with
// offline_mode on and off.
import { defineJourney } from "../journey.mjs";

const REPLY = "I need a moment, please. I am still typing.";
const THEIRS = "Good morning. How can I help you today?";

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
    { id: "told", title: "when the connection dies during Speak, the words stay on the screen and the page says they are not said yet", ...about },
    { id: "not-lost", title: "when the connection is found to be gone, the words are still there and the page says they may not have been said", ...about },
    { id: "once", title: "connected again, the reply is said once, and the notice goes away", ...about },
    { id: "quiet", title: "after that it is not said a second time", ...about },
  ],
  open: {
    // a server that confirms each message and says where its sound went, as the WP15 one does
    prepare: (server) => Object.assign(server, { answers: true, remembers: true, sounds: true }),
  },
  async play({ page, site, step, done, appears, goes, quiet, visit }) {
    const { server } = site;
    const words = page.getByText(REPLY, { exact: true });
    const box = page.getByRole("textbox", { name: "Type what you want to say" });
    const notice = (start) => page.getByRole(/^Still/.test(start) ? "status" : "alert").filter({ hasText: start }).filter({ hasText: REPLY });
    const warning = page.getByRole("alert").filter({ hasText: REPLY });
    const said = () => server.spoken.filter((u) => u.text === REPLY).length;
    const played = () => server.played.filter((text) => text === REPLY).length;

    await step("Open the conversation", () => visit("/conversation/c1", box));
    await appears(page.getByText("You: Online"));
    await step("The other person speaks", async () => server.say(1, THEIRS));
    await done("opens", await appears(page.getByText(THEIRS, { exact: true })));

    await step("Type a reply", () => box.fill(REPLY));
    await step("The connection dies without a sign", async () => server.deafen("lost"));
    await step("Press Speak", () => page.getByRole("button", { name: "Speak", exact: true }).click());
    await done("told", await appears(notice("Still sending. Not said yet.")), "no notice that the words are not said yet");

    server.socketDown = true;
    await step("The page finds out that the connection is gone", async () => {});
    await done("not-lost", (await appears(notice("This may not have been said."))) && said() === 0, `no notice, or it was said ${said()} times`);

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
  },
});
