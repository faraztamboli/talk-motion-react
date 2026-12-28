/* eslint-env node */
// The community (Deaf-first WP22, flag community): joining, writing, answering, reporting,
// blocking, deleting and leaving.
//
// Who may read, write and decide is worked out by the real server and tested there
// (test_community.py); here it is what the person reads, what is asked before something is gone,
// and that nothing is ticked, chosen or sent for them.
import { defineJourney } from "../journey.mjs";

const about = {
  items: [],
  notCovered: "The other people, their words and the rules' answers are made up by the stand-in server: nothing here says that a real community is safe, that moderators are quick enough, or that the rules are understood. A finger, a screen reader and people who sign are not part of this.",
  needs: "stand-in",
  why: "it needs other members, agreed rules and named moderators, which staging does not have",
};

export default defineJourney({
  name: "community",
  flags: { community: true },
  parts: [
    { id: "asked-first", title: "before joining: the rules are there, nothing is ticked, and nobody's posts are shown", ...about },
    { id: "joined", title: "after joining, the posts are there: words, and a signed video that is named", ...about },
    { id: "written", title: "a post is sent once, and the page says that everyone in the community sees it", ...about },
    { id: "answered", title: "an answer is under the post it belongs to", ...about },
    { id: "report-asks", title: "a report: no reason is chosen beforehand, and in danger it says to call for help", ...about },
    { id: "reported", title: "it is sent with the reason the person chose, and nobody is blocked by it", ...about },
    { id: "blocked", title: "after a question, a blocked person's posts are gone", ...about },
    { id: "unblocked", title: "and they are back when the person undoes it", ...about },
    { id: "deleted", title: "a post of one's own is deleted only after a question", ...about },
    { id: "left", title: "leaving is asked too, and then the person is asked to join again", ...about },
  ],
  open: { server: { community: {} } },
  async play({ page, site, step, done, appears, goes, visit }) {
    const { community } = site.server;
    const button = (name) => page.getByRole("button", { name });
    const box = (name) => page.getByRole("checkbox", { name });
    const calls = (method, path) => community.calls.filter(([m, p]) => m === method && p.endsWith(path));
    const says = (words) => appears(page.getByRole("status").filter({ hasText: words }));
    const words = page.getByText(/Is there a Deaf coffee morning/);
    const mine = page.getByText("Hello from the harbour");
    const sure = (name) => page.getByRole("alertdialog", { name });

    await step("Open the community", () => visit("/community/posts", page.getByRole("heading", { name: "Join the community" })));
    const ticked = await page.getByRole("checkbox", { checked: true }).count();
    await done("asked-first", ticked === 0 && (await appears(page.getByText("Be kind. No insults, threats or bullying."))) && (await words.count()) === 0, `${ticked} ticked`);

    await step("Write a name, tick both boxes, and join", async () => {
      await page.getByLabel("Your name here").fill("Dana");
      await box("I am 18 or older.").check();
      await box("I have read the rules and will keep to them.").check();
      await button("Join").click();
    });
    await done("joined", (await appears(words)) && (await appears(page.getByRole("link", { name: "Watch the signed video: Robin" }))) && calls("PUT", "/me").length === 1);

    await step("Write a post and send it", async () => {
      await page.getByLabel("Write a post").fill("Hello from the harbour");
      await button("Post it").click();
    });
    await done("written", (await says("Everyone in the community can see it.")) && (await appears(mine)) && calls("POST", "/posts").length === 1, JSON.stringify(community.calls));

    await step("Open Sam's post", () => page.getByRole("link", { name: /^Read the answers \(1\) to Sam/ }).click());
    await appears(page.getByText("Yes, on Saturdays at ten."));
    await step("Write an answer and send it", async () => {
      await page.getByLabel("Write an answer to Sam").fill("See you there");
      await button("Send the answer").click();
    });
    await done("answered", (await says("Your answer is there.")) && (await appears(page.getByRole("listitem").filter({ hasText: "See you there" }))) && calls("POST", "/posts/p-sam/answers").length === 1, JSON.stringify(community.calls));

    await step("Go back and press Report at Sam's post", async () => {
      await page.getByRole("link", { name: "Back to all posts" }).click();
      await button("Report: Sam").click();
    });
    const ask = page.getByRole("dialog", { name: "Report what Sam wrote" });
    await appears(ask);
    const chosen = await ask.getByRole("radio", { checked: true }).count();
    await step("Choose Someone may hurt themselves", () => ask.getByRole("radio", { name: "Someone may hurt themselves" }).check());
    await done("report-asks", chosen === 0 && (await appears(ask.getByText(/contact the emergency services/))) && calls("POST", "/report").length === 0, `${chosen} chosen`);
    await step("Choose another reason and send it", async () => {
      await ask.getByRole("radio", { name: "Insults, threats or bullying" }).check();
      await ask.getByRole("button", { name: "Send the report" }).click();
    });
    const [report] = calls("POST", "/posts/p-sam/report");
    await done("reported", (await says("A moderator will read your report.")) && calls("POST", "/posts/p-sam/report")[0]?.[2].reason === "respect" && calls("PUT", "/block").length === 0, JSON.stringify(report));

    await step("Press Block at Sam's post", () => button("Block: Sam").click());
    const askedBlock = (await appears(sure("Block Sam?"))) && calls("PUT", "/block").length === 0;
    await step("Press Block in the question", () => sure("Block Sam?").getByRole("button", { name: "Block" }).click());
    await done("blocked", askedBlock && (await says("You have blocked Sam.")) && (await goes(words)), `asked: ${askedBlock}`);
    await step("Open You and this community, and unblock", async () => {
      await page.getByText("You and this community").click();
      await button("Unblock: Sam").click();
    });
    await done("unblocked", (await says("You see Sam again.")) && (await appears(words)));

    await step("Press Delete at the own post", () => button(/^Delete: /).click());
    const askedDelete = (await appears(sure("Delete this post?"))) && calls("DELETE", "/posts/mine-1").length === 0;
    await step("Press Delete in the question", () => sure("Delete this post?").getByRole("button", { name: "Delete" }).click());
    await done("deleted", askedDelete && (await says("It is deleted.")) && (await goes(mine)), `asked: ${askedDelete}`);

    const leave = "Leave, and delete everything you wrote here?";
    await step("Press Leave the community", async () => {
      const out = button("Leave the community");
      if (!(await out.count()) || !(await out.first().boundingBox())) await page.getByText("You and this community").click();
      await button("Leave the community").click();
    });
    const askedLeave = (await appears(sure(leave))) && calls("DELETE", "/me").length === 0;
    await step("Press it in the question", () => sure(leave).getByRole("button", { name: "Leave the community" }).click());
    await done("left", askedLeave && (await says("You have left the community")) && (await appears(page.getByRole("heading", { name: "Join the community" }))) && (await words.count()) === 0, `asked: ${askedLeave}`);
  },
});
