/* eslint-env node */
// A person starts a conversation, finds the microphone off, reads the other person's words and has
// a typed reply said once.
import { defineJourney } from "../journey.mjs";

const REPLY = "Outside, please. Thank you.";
const THEIRS = "Your table will be ready in about ten minutes.";
const NOT_COVERED = "No real voice, microphone or permission question; nobody judged whether the way is easy to find.";

export default defineJourney({
  name: "start-conversation",
  flags: { workspace: true },
  parts: [
    { id: "home", title: "Home leads to a conversation with one press", items: ["C-2"], notCovered: NOT_COVERED, needs: "stand-in", why: "Home waits for the classic service, which does not run in staging" },
    { id: "microphone-off", title: "the conversation opens with the microphone off", items: ["C-2"], notCovered: NOT_COVERED },
    { id: "their-words", title: "the other person's words can be read", items: ["C-2"], notCovered: NOT_COVERED, needs: "stand-in", why: "nobody else is in the conversation in staging" },
    { id: "reply-once", title: "a typed reply is in the conversation once, and the box is empty for the next one", items: ["C-2"], notCovered: NOT_COVERED },
  ],
  async play({ page, site, step, done, can, appears, visit }) {
    const box = page.getByRole("textbox", { name: "Type what you want to say" });
    // The conversation opens in the way of taking part that was chosen last, or in captions.
    const inside = page.getByText("You: Online");
    if (can("home")) {
      const start = page.getByRole("button", { name: "Start a conversation", exact: true });
      await step("Open Home", () => visit(site.start, start));
      await step("Press Start a conversation", () => start.click());
      // On a device that has not been used before Home asks how, on the start page.
      const go = page.getByRole("button", { name: "Start", exact: true });
      await go.or(inside).first().waitFor({ state: "visible", timeout: 60000 });
      if (await go.count()) await step("Press Start", () => go.click());
      await done("home", await appears(inside));
    } else {
      const go = page.getByRole("button", { name: "Start", exact: true });
      await step("Open the page to start a conversation", () => visit(site.start, go));
      await step("Press Start", () => go.click());
      await inside.waitFor({ state: "visible", timeout: 60000 });
    }
    await done("microphone-off", (await appears(inside)) && (await appears(page.getByRole("switch", { name: "Listen to speech", checked: false }))));

    if (can("their-words")) {
      await step("The other person speaks", async () => site.server.say(1, THEIRS));
      await done("their-words", await appears(page.getByText(THEIRS, { exact: true })));
    }

    const conversation = new URL(page.url()).pathname.split("/").pop();
    if (!(await box.isVisible())) await step("Press Type", () => page.getByRole("radiogroup", { name: "How to take part" }).getByText("Type", { exact: true }).click());
    await step("Type a reply", () => box.fill(REPLY));
    const before = await site.received(conversation, REPLY);
    await step("Press Speak", () => page.getByRole("button", { name: "Speak", exact: true }).click());
    const shown = await appears(page.getByText(REPLY, { exact: true }));
    const count = await site.received(conversation, REPLY);
    await done("reply-once", before === 0 && shown && count === 1 && (await box.inputValue()) === "", `before Speak ${before} times, after it ${count} times; on the screen: ${shown}`);
  },
});
