/* eslint-env node */
// A person writes a fact about themselves, and says it in a conversation (Deaf-first AI-15, flag
// confirmed_facts).
//
// The stand-in server keeps the facts and offers the replies it is told to offer. WHICH fact
// answers a question is decided by the real server and tested there (test_personal_facts.py).
import { defineJourney } from "../journey.mjs";

const LATEX = "I am allergic to latex.";
const NAME = "My name is Sam Lee.";
const AGREES = "Yes, I agree to surgery.";
const THEIRS = "Do you have any allergies?";

const about = {
  items: [],
  notCovered: "The replies are offered by the stand-in server, not chosen by the real one; no voice is heard; a finger, a real keyboard, a phone's own list picker and a screen reader are not part of this.",
  needs: "stand-in",
  why: "it starts with a fact confirmed long ago and with replies that are fixed beforehand, which staging does not give",
};

export default defineJourney({
  name: "confirmed-facts",
  flags: { workspace: true, confirmed_facts: true },
  parts: [
    { id: "listed", title: "the page shows the person's facts, and asks about one that was confirmed long ago", ...about },
    { id: "still-right", title: "one press says that the old one is still right", ...about },
    { id: "added", title: "a new fact is saved with its kind and shown as confirmed", ...about },
    { id: "refused", title: "a fact that agrees to something in advance is refused, and the words stay in the box", ...about },
    { id: "offered", title: "in a conversation the fact is offered as written, labelled, and nothing is said by itself", ...about },
    { id: "said", title: "after choosing it and pressing Speak, exactly those words are said, once", ...about },
    { id: "removed", title: "a fact is removed only after a question", ...about },
  ],
  open: {
    server: { confirmedFacts: [{ id: "old", kind: "name", text: NAME, confirmed_at: "2026-02-01T10:00:00Z", stale: true }] },
    prepare: (server) => Object.assign(server, {
      answers: true,
      sounds: true,
      suggest: () => ({
        items: [
          { text: LATEX, source: "fact", fact_kind: "allergy", fact_confirmed: "2026-12-26", fact_stale: false },
          { text: "Let me check my notes.", source: "safe" },
        ],
        notices: [],
      }),
    }),
  },
  async play({ page, site, step, done, appears, goes, visit }) {
    const { server } = site;
    const heading = page.getByRole("heading", { name: "Facts about me" });
    const fact = (text) => page.getByRole("list", { name: "Facts about me" }).getByRole("listitem").filter({ hasText: text });
    const words = page.getByRole("textbox", { name: "The words to say" });
    const add = page.getByRole("button", { name: "Add, this is right" });

    await step("Open Speaking for me", () => visit("/conversation/speaking", heading));
    await done("listed", await appears(fact(NAME).getByText(/Is this still right\?/)));

    await step("Press Still right", () => page.getByRole("button", { name: `Still right: ${NAME}` }).click());
    await done("still-right", await appears(fact(NAME).getByText(/You confirmed this on/)));

    await step("Choose Allergies, write the fact and add it", async () => {
      await page.getByRole("combobox", { name: "What it is about" }).selectOption({ label: "Allergies" });
      await words.fill(LATEX);
      await add.click();
    });
    await done("added", (await appears(fact(LATEX).getByText("Allergies"))) && (await appears(fact(LATEX).getByText(/You confirmed this on/))));

    await step("Try to add a fact that agrees to something", async () => {
      await words.fill(AGREES);
      await add.click();
    });
    await done("refused", (await appears(page.getByRole("alert").filter({ hasText: "cannot agree to something in advance" }))) && (await words.inputValue()) === AGREES && (await fact(AGREES).count()) === 0);

    const box = page.getByRole("textbox", { name: "Type what you want to say" });
    await step("Open a conversation", () => visit("/conversation/c1", box));
    await appears(page.getByText("You: Online"));
    await step("The other person asks about allergies", async () => server.say(1, THEIRS));
    const reply = page.getByRole("button", { name: LATEX }).filter({ hasText: "Your confirmed fact" });
    await done("offered", (await appears(reply)) && server.spoken.length === 0, `offered: ${await reply.count()}, said ${server.spoken.length} times`);

    await step("Choose the fact", () => reply.first().click());
    const inBox = await box.inputValue();
    const early = server.spoken.length;
    await step("Press Speak", () => page.getByRole("button", { name: "Speak", exact: true }).click());
    await appears(page.getByText(LATEX, { exact: true }));
    const said = server.spoken.map((u) => u.text);
    await done("said", inBox === LATEX && early === 0 && said.length === 1 && said[0] === LATEX, `in the box: ${inBox}; said: ${JSON.stringify(said)}`);

    await step("Go back to Speaking for me", () => visit("/conversation/speaking", fact(LATEX)));
    await step("Press Remove", () => page.getByRole("button", { name: `Remove: ${LATEX}` }).click());
    const ask = page.getByRole("alertdialog", { name: "Remove this fact?" });
    const asked = (await appears(ask)) && server.facts.length === 2;
    await step("Press Remove in the question", () => ask.getByRole("button", { name: "Remove" }).click());
    await done("removed", asked && (await goes(fact(LATEX))) && server.facts.length === 1, `asked: ${asked}, kept: ${server.facts.length}`);
  },
});
