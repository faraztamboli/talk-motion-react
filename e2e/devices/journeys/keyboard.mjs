/* eslint-env node */
// Start a conversation, reply, and show words large with the keyboard only (checklist B-3).
import { defineJourney } from "../journey.mjs";

const REPLY = "Two tickets, please.";
const WORDS = "Which bus goes to the station?";
const about = {
  items: ["B-3"],
  notCovered: "No screen reader; the other pages on the path are not part of this; whether the focus is easy to see is measured (an outline or a ring), not judged by a person.",
  needs: "keyboard",
};
const MOST = 80; // more stops than any of these pages has

export default defineJourney({
  name: "keyboard",
  flags: { workspace: true, show_text: true },
  parts: [
    { id: "start", title: "Start is reached with Tab and pressed with Enter", ...about },
    { id: "reply", title: "the reply is typed, and Speak reached and pressed: said once", ...about },
    { id: "show", title: "words are typed, shown large, and changed again", ...about },
    { id: "focus-seen", title: "at every stop something shows where the focus is", ...about },
  ],
  async play({ page, site, target, step, done, appears, visit }) {
    const unseen = [];
    /** Where the focus is, and whether the page draws anything around it. */
    const stop = () => page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const drawn = (node) => {
        const s = getComputedStyle(node);
        return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
      };
      // A text box, a switch or a radio is often drawn by the box around it.
      let node = el;
      for (let up = 0; node && up < 4; up += 1, node = node.parentElement) if (drawn(node)) return { seen: true };
      return { seen: false, what: `${el.tagName.toLowerCase()} ${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40)}` };
    });
    /** Tab until this control has the focus. */
    const tabTo = async (control, what) => {
      for (let i = 0; i < MOST; i += 1) {
        if ((await control.count()) && (await control.first().evaluate((el) => el === document.activeElement))) return;
        await page.keyboard.press(target.tabKey || "Tab");
        const now = await stop();
        if (now && !now.seen && !unseen.includes(now.what)) unseen.push(now.what);
      }
      throw new Error(`${what} was not reached with ${MOST} presses of Tab`);
    };
    const box = page.getByRole("textbox", { name: "Type what you want to say" });

    const start = page.getByRole("button", { name: "Start", exact: true });
    await step("Open the page to start a conversation", () => visit("/conversation", start));
    await step("Tab to Start", () => tabTo(start, "Start"));
    await step("Press Enter", () => page.keyboard.press("Enter"));
    await done("start", (await appears(box)) && (await appears(page.getByText("You: Online"))));

    const conversation = new URL(page.url()).pathname.split("/").pop();
    await step("Tab to the box and type", async () => {
      await tabTo(box, "the typing box");
      await page.keyboard.type(REPLY);
    });
    await step("Tab to Speak and press Enter", async () => {
      await tabTo(page.getByRole("button", { name: "Speak", exact: true }), "Speak");
      await page.keyboard.press("Enter");
    });
    const shown = await appears(page.getByText(REPLY, { exact: true }));
    const count = await site.received(conversation, REPLY);
    await done("reply", shown && count === 1, `received ${count} times; on the screen: ${shown}`);

    const what = page.getByRole("textbox", { name: "What do you want to show?" });
    const large = page.getByRole("group", { name: "The words you are showing" });
    // The words are changed in the window that shows them. It covers the page's own box, which a
    // person does not see, but which a search by name still finds.
    const inWindow = page.getByRole("dialog").getByRole("textbox", { name: "What do you want to show?" });
    await step("Open Show text", () => visit("/show", what));
    await step("Tab to the box and type", async () => {
      await tabTo(what, "the box");
      await page.keyboard.type(WORDS);
    });
    await step("Tab to Show it large and press Enter", async () => {
      await tabTo(page.getByRole("button", { name: "Show it large", exact: true }), "Show it large");
      await page.keyboard.press("Enter");
    });
    const there = await appears(large.getByText(WORDS, { exact: true }));
    await step("Tab to Change the words and press Enter", async () => {
      await tabTo(page.getByRole("button", { name: "Change the words", exact: true }), "Change the words");
      await page.keyboard.press("Enter");
    });
    await done("show", there && (await appears(inWindow)) && (await inWindow.inputValue()) === WORDS);
    await done("focus-seen", unseen.length === 0, `nothing is drawn around: ${unseen.join("; ")}`);
  },
});
