/* eslint-env node */
// Portable journey: a person writes a fact about themselves, and says it in a conversation
// (Deaf-first AI-15, flag confirmed_facts). Written as reply-survives.mjs explains.
//
// The stand-in server keeps the facts and offers the replies it is told to offer. WHICH fact
// answers a question is decided by the real server and tested there (test_personal_facts.py).
import path from "node:path";
import { FLAGS, makeServer, returningPerson } from "../journeys/lib.mjs";
import { serveStandIn } from "../journeys/standin.mjs";

const LATEX = "I am allergic to latex.";
const NAME = "My name is Sam Lee.";
const AGREES = "Yes, I agree to surgery.";
const THEIRS = "Do you have any allergies?";
const IN_TIME = 20000;

export const items = [];
export const notCovered = "The replies are offered by the stand-in server, not chosen by the real one; no voice is heard; a finger, a real keyboard, a phone's own list picker and a screen reader are not part of this.";

const PARTS = [
  ["listed", "the page shows the person's facts, and asks about one that was confirmed long ago"],
  ["still-right", "one press says that the old one is still right"],
  ["added", "a new fact is saved with its kind and shown as confirmed"],
  ["refused", "a fact that agrees to something in advance is refused, and the words stay in the box"],
  ["offered", "in a conversation the fact is offered as written, labelled, and nothing is said by itself"],
  ["said", "after choosing it and pressing Speak, exactly those words are said, once"],
  ["removed", "a fact is removed only after a question"],
];

export const name = "confirmed-facts";
export const checks = PARTS.map(([id]) => `${name}/${id}`);
export const flags = { ...FLAGS, workspace: true, confirmed_facts: true };

export async function run({ target, dist, record, out, settings }) {
  const server = makeServer({
    flags,
    preferences: returningPerson({ theme: settings.theme, ...(settings.textSize ? { text_size: settings.textSize } : {}) }),
    confirmedFacts: [{ id: "old", kind: "name", text: NAME, confirmed_at: "2026-02-01T10:00:00Z", stale: true }],
  });
  server.answers = true;
  server.sounds = true;
  server.suggest = () => ({
    items: [
      { text: LATEX, source: "fact", fact_kind: "allergy", fact_confirmed: "2026-12-26", fact_stale: false },
      { text: "Let me check my notes.", source: "safe" },
    ],
    notices: [],
  });
  const site = await serveStandIn({ dist, server, seed: { theme: settings.theme } });
  const steps = [];
  let context;
  let page;
  let part = PARTS[0][0];
  const done = async (id, ok, message = "") => {
    const picture = path.join(out, `${record.run_id}-${id}.png`);
    await page.screenshot({ path: picture, fullPage: id !== "offered" && id !== "said" });
    record.check({
      id: `${name}/${id}`, items, covers: "part", notCovered, result: ok ? "pass" : "fail",
      steps: [...steps], message: ok ? "" : message || PARTS.find(([p]) => p === id)[1], files: [picture],
    });
    part = PARTS[PARTS.findIndex(([p]) => p === id) + 1]?.[0] || null;
  };
  const step = async (words, act) => {
    steps.push(words);
    await act();
  };
  const appears = (locator) => locator.first().waitFor({ state: "visible", timeout: IN_TIME }).then(() => true, () => false);
  const goes = (locator) => locator.first().waitFor({ state: "hidden", timeout: IN_TIME }).then(() => true, () => false);

  try {
    await target.reach(site.port);
    context = await target.newContext();
    page = await context.newPage();
    const fact = (text) => page.getByRole("list", { name: "Facts about me" }).getByRole("listitem").filter({ hasText: text });
    const words = page.getByRole("textbox", { name: "The words to say" });
    const add = page.getByRole("button", { name: "Add, this is right" });

    await step("Open Speaking for me", () => page.goto(`${site.url}/conversation/speaking`, { waitUntil: "domcontentloaded", timeout: 60000 }));
    await page.getByRole("heading", { name: "Facts about me" }).waitFor({ state: "visible", timeout: 60000 });
    record.found(await target.detect(page));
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

    await step("Open a conversation", () => page.goto(`${site.url}/conversation/c1`, { waitUntil: "domcontentloaded", timeout: 60000 }));
    const box = page.getByRole("textbox", { name: "Type what you want to say" });
    await box.waitFor({ state: "visible", timeout: 60000 });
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

    await step("Go back to Speaking for me and press Remove", async () => {
      await page.goto(`${site.url}/conversation/speaking`, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.getByRole("button", { name: `Remove: ${LATEX}` }).click({ timeout: 60000 });
    });
    const ask = page.getByRole("alertdialog", { name: "Remove this fact?" });
    const asked = (await appears(ask)) && server.facts.length === 2;
    await step("Press Remove in the question", () => ask.getByRole("button", { name: "Remove" }).click());
    await done("removed", asked && (await goes(fact(LATEX))) && server.facts.length === 1, `asked: ${asked}, kept: ${server.facts.length}`);
  } catch (ex) {
    if (part) {
      record.check({ id: `${name}/${part}`, items, covers: "part", notCovered, result: "error", steps, message: `${ex.message.split("\n")[0]}${site.failures.length ? `; stand-in: ${site.failures[0]}` : ""}` });
    }
  } finally {
    await page?.close().catch(() => {});
    await context?.close().catch(() => {});
    await site.close();
  }
}
