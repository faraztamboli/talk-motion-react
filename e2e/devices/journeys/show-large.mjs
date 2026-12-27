/* eslint-env node */
// Type words and show them large to somebody (checklist E-6, E-7).
import { defineJourney } from "../journey.mjs";

const WORDS = "Where is platform 4, please?";
const NOT_COVERED = "Whether a phone's own keyboard is closed is not asked of the phone, only whether the page still has a text box in use; nobody read it at arm's length.";
const OFFLINE = "The network is cut by the browser's own switch, not by a real one going away.";

export default defineJourney({
  name: "show-large",
  flags: { show_text: true },
  parts: [
    { id: "shown", title: "the words are shown, and no text box is in use", items: ["E-6"], notCovered: NOT_COVERED },
    { id: "whole", title: "the words are whole on the screen", items: ["E-6"], notCovered: NOT_COVERED },
    { id: "back", title: "Change the words goes back to them", items: ["E-6"], notCovered: NOT_COVERED },
    { id: "offline", title: "with the page open, it works without a connection", items: ["E-7"], notCovered: OFFLINE },
  ],
  async play({ page, step, done, appears, visit }) {
    const box = page.getByRole("textbox", { name: "What do you want to show?" });
    const show = page.getByRole("button", { name: "Show it large", exact: true });
    // The words are changed in the window that shows them. It covers the page's own box, which a
    // person does not see, but which a search by name still finds.
    const inWindow = page.getByRole("dialog").getByRole("textbox", { name: "What do you want to show?" });
    const large = page.getByRole("group", { name: "The words you are showing" });
    const change = page.getByRole("button", { name: "Change the words", exact: true });
    const inUse = () => page.evaluate(() => /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || ""));

    await step("Open Show text", () => visit("/show", box));
    await step("Type the words", () => box.fill(WORDS));
    await step("Press Show it large", () => show.click());
    const there = await appears(large.getByText(WORDS, { exact: true }));
    await done("shown", there && !(await inUse()), `on the screen: ${there}; a text box is in use: ${await inUse()}`);

    const at = await large.getByText(WORDS, { exact: true }).boundingBox();
    const screen = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await done("whole", Boolean(at) && at.x >= -1 && at.y >= -1 && at.x + at.width <= screen.width + 1 && at.y + at.height <= screen.height + 1, JSON.stringify({ at, screen }));

    await step("Press Change the words", () => change.click());
    await done("back", (await appears(inWindow)) && (await inWindow.inputValue()) === WORDS);

    await step("The connection goes", () => page.context().setOffline(true));
    try {
      await step("Type other words and show them", async () => {
        await inWindow.fill("Thank you.");
        await page.getByRole("dialog").getByRole("button", { name: "Show it large", exact: true }).click();
      });
      await done("offline", await appears(large.getByText("Thank you.", { exact: true })));
    } finally {
      await page.context().setOffline(false);
    }
  },
});
