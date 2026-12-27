/* eslint-env node */
// The sign dictionary (Deaf-first WP17) and what a person allows with a recording of theirs (WP18),
// flag sign_dictionary.
//
// WHAT may be shown is decided by the real server and tested there (test_sign_dictionary.py); here
// it is what the person reads, what is asked, and that nothing is answered or sent for them.
import { defineJourney } from "../journey.mjs";

const about = {
  items: [],
  notCovered: "The words, the recordings and the reviewer's decision are made up by the stand-in server, and the video is a drawing: nothing here says that a sign is right. A finger, a phone's own list picker, a screen reader and whether signers understand the questions are not part of this.",
  needs: "stand-in",
  why: "it needs words, a checked recording and a reviewer's decision, which staging does not have",
};

export default defineJourney({
  name: "sign-dictionary",
  flags: { sign_dictionary: true },
  parts: [
    { id: "found", title: "a word is found, with its meanings and how many recordings are checked", ...about },
    { id: "word", title: "the word shows each meaning and way to sign it, and the video does not start by itself", ...about },
    { id: "reported", title: "a wrong sign is reported with the reason the person chose", ...about },
    { id: "not-there", title: "a word that is not there: older videos are shown as not checked", ...about },
    { id: "nothing-ticked", title: "offering a recording: no question is answered beforehand, and training is not asked", ...about },
    { id: "saved", title: "it is saved with the person's own answers, and sent to nobody", ...about },
    { id: "sent", title: "it is sent to be checked when the person presses that", ...about },
    { id: "no-longer", title: "after it was checked, one press takes it out of the dictionary", ...about },
    { id: "taken-back", title: "it is taken back only after a question, and then it has no video any more", ...about },
  ],
  open: { server: { signs: {} } },
  async play({ page, site, step, done, appears, goes, visit }) {
    const { signs } = site.server;
    const box = (name) => page.getByRole("checkbox", { name });
    const link = (name) => page.getByRole("link", { name, exact: true });
    const calls = (path) => signs.calls.filter(([, p]) => p.endsWith(path));
    const field = page.getByRole("textbox", { name: "Word or meaning" });
    const find = async (words) => {
      await field.fill(words);
      await page.getByRole("button", { name: "Find" }).click();
    };

    await step("Open the sign dictionary", () => visit("/learn/dictionary", link("river")));
    await step("Look for money", () => find("money"));
    await goes(link("river"));
    const row = page.getByRole("listitem").filter({ has: link("bank") });
    await done("found", (await appears(row.getByText("1 checked recording"))) && (await appears(row.getByText(/where money is kept; the side of a river/))));

    await step("Open the word", () => link("bank").click());
    const video = page.getByLabel("Sign for bank: where money is kept. Usual, recording 1");
    const there = (await appears(video)) && (await appears(page.getByRole("heading", { name: "Older people (South)" })));
    await done("word", there && (await appears(page.getByText(/Checked by a sign reviewer on/))) && (await video.evaluate((v) => v.paused)));

    await step("Press Report a wrong sign", () => page.getByRole("button", { name: "Report a wrong sign: bank" }).click());
    const ask = page.getByRole("dialog");
    await step("Choose what is wrong and send it", async () => {
      await ask.getByRole("radio", { name: "It is the sign for another meaning" }).check();
      await ask.getByRole("button", { name: "Send the report" }).click();
    });
    const thanks = await appears(page.getByText(/Thank you\. A sign reviewer/));
    await done("reported", thanks && calls("/report").length === 1 && calls("/report")[0][2].reason === "wrong_meaning", JSON.stringify(signs.calls));

    await step("Look for a word that is not there", async () => {
      await visit("/learn/dictionary", field);
      await find("tree");
    });
    await done("not-there", (await appears(page.getByText("“tree” is not in the dictionary yet."))) && (await appears(page.getByRole("heading", { name: /^Not checked/ }))));

    await step("Open the word bank and offer a recording", async () => {
      await visit("/learn/dictionary/w-bank", page.getByRole("heading", { name: "bank", exact: true }));
      await page.getByRole("link", { name: /^Offer a recording of yours for bank: where money is kept \(Usual\)/ }).click();
    });
    const dictionary = box(/^Show this video of me/);
    await appears(dictionary);
    const ticked = await page.getByRole("checkbox", { checked: true }).count();
    await done("nothing-ticked", ticked === 0 && (await box(/train/).count()) === 0 && (await appears(page.getByText(/not used to train computer programs/))), `${ticked} ticked`);

    await step("Choose a video, say that it is me, allow the dictionary, and save", async () => {
      await page.getByRole("combobox", { name: "Which of your videos?" }).selectOption({ label: "bank (7)" });
      await box(/^I am the person in this video/).check();
      await dictionary.check();
      await page.getByRole("button", { name: /^Save/ }).click();
    });
    const saved = await appears(page.getByText(/Not sent to be checked\. Nobody else sees it\./));
    const answers = signs.mine[0]?.permissions || {};
    await done("saved", saved && answers.dictionary === true && answers.attribution === false && answers.training === false && calls("/submit").length === 0, JSON.stringify(signs.calls));

    await step("Send it to be checked", () => page.getByRole("button", { name: /^Send it to be checked/ }).click());
    await done("sent", (await appears(page.getByText(/Waiting for a sign reviewer/))) && calls("/submit").length === 1);

    signs.approve("mine-1");
    await step("Come back after it was checked", () => visit("/learn/dictionary/mine", page.getByText("Checked, and shown in the dictionary.")));
    // The box follows the server's answer, so it is clicked and then looked at.
    await step("Take the tick away", () => dictionary.click());
    await done("no-longer", (await appears(page.getByText("Checked, but not shown: you do not allow it."))) && signs.mine[0].shown === false);

    await step("Press Take it back", () => page.getByRole("button", { name: /^Take it back/ }).click());
    const sure = page.getByRole("alertdialog", { name: "Take this recording back?" });
    const asked = (await appears(sure)) && calls("/withdraw").length === 0;
    await step("Press Take it back in the question", () => sure.getByRole("button", { name: "Take it back" }).click());
    await done("taken-back", asked && (await appears(page.getByText(/The dictionary does not use it any more/))) && (await page.getByRole("checkbox").count()) === 0, `asked: ${asked}`);
  },
});
