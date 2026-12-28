/* eslint-env node */
// The moderators' page of the community (Deaf-first WP22, flag community): what was reported, a
// decision with its rule, and taking a decision back. And the community while it is closed.
import { defineJourney } from "../journey.mjs";

const about = {
  items: [],
  notCovered: "The report and the person who wrote the post are made up by the stand-in server. Whether moderators decide well and in time, and what reading such reports asks of them, cannot be seen here.",
  needs: "stand-in",
  why: "it needs a named moderator and a report, which staging does not have",
};

export default defineJourney({
  name: "community-desk",
  flags: { community: true },
  parts: [
    { id: "report-read", title: "the moderator reads what was reported and why, and no decision is chosen beforehand", ...about },
    { id: "rule-needed", title: "hiding needs the rule it is about", ...about },
    { id: "hidden", title: "the decision is saved, and the report is no longer open", ...about },
    { id: "shown-again", title: "a decision is taken back after a question, and both stay in the list", ...about },
    { id: "closed", title: "with too few moderators nobody can write; the posts can still be read and reported", ...about },
  ],
  open: { server: { community: { name: "Dana", moderator: true, closed: "moderators" } } },
  async play({ page, site, step, done, appears, goes, visit }) {
    const { community } = site.server;
    const button = (name) => page.getByRole("button", { name });
    const decided = () => community.calls.filter(([, p]) => p === "/community/desk/decide");
    const save = () => button(/^Save the decision/).click();
    const reported = page.getByRole("heading", { name: "A post by Sam" });

    await step("Open the moderators' page from the community", async () => {
      await visit("/community/posts", page.getByRole("link", { name: "Read the reports (moderators)" }));
      await page.getByRole("link", { name: "Read the reports (moderators)" }).click();
    });
    const there = (await appears(reported)) && (await appears(page.getByText("This is about my sister.")));
    const chosen = await page.getByRole("radio", { checked: true }).count();
    await done("report-read", there && chosen === 0, `${chosen} chosen`);

    await step("Choose Hide it and save", async () => {
      await page.getByRole("radio", { name: "Hide it", exact: true }).check();
      await save();
    });
    await done("rule-needed", (await appears(page.getByRole("alert").filter({ hasText: "Choose the rule it is about." }))) && decided().length === 0);
    await step("Choose the rule and save", async () => {
      await page.getByLabel(/^Which rule/).selectOption({ label: "Be kind. No insults, threats or bullying." });
      await save();
    });
    await done("hidden", (await appears(page.getByRole("status").filter({ hasText: "Your decision is saved." }))) && (await goes(reported)) && decided().length === 1 && decided()[0][2].rule === "respect", JSON.stringify(decided()));

    await step("Press Show it again", () => button("Show it again: Sam").click());
    const ask = page.getByRole("alertdialog", { name: "Show this to everyone again?" });
    const asked = (await appears(ask)) && !community.calls.some(([, p]) => p.endsWith("/undo"));
    await step("Press it in the question", () => ask.getByRole("button", { name: "Show it again" }).click());
    await done("shown-again", asked && (await appears(page.getByText("Shown again"))) && (await appears(page.getByText("Hidden", { exact: true }))), `asked: ${asked}`);

    await step("Open the community again", () => visit("/community/posts", page.getByText(/Is there a Deaf coffee morning/)));
    await done("closed", (await appears(page.getByText(/not enough moderators/))) && (await page.getByLabel("Write a post").count()) === 0 && (await appears(button("Report: Sam"))));
  },
});
