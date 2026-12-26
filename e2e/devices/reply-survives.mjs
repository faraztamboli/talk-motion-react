/* eslint-env node */
// Portable journey: a typed reply survives a connection that dies (REVIEW-R68, R68-W1; checklist
// P-1 and D-7), with offline_mode on and off.
//
// How a portable journey is written:
//   - a control is found by its role and its name, a text by its words: what a person has, and
//     what every way of driving a browser can look up;
//   - it waits for what the person would see, never for a number of milliseconds. The one pause
//     here (QUIET) is to show that nothing happens, which cannot be waited for;
//   - what the server saw is asked of the stand-in, not of the page;
//   - it changes nothing inside the page and reads nothing of the app's own.
import path from "node:path";
import { FLAGS, makeServer, returningPerson } from "../journeys/lib.mjs";
import { serveStandIn } from "../journeys/standin.mjs";

const REPLY = "I need a moment, please. I am still typing.";
const THEIRS = "Good morning. How can I help you today?";
const QUIET = 2500;
const IN_TIME = 20000; // for things that take a second or two on a phone

export const items = ["P-1", "D-7"];
export const notCovered = "The connection is cut by the stand-in server, not by a real network going away; no voice is heard; a finger, a real keyboard and the phone going to sleep are not part of this.";

const PARTS = [
  ["opens", "the conversation opens, and the other person's words can be read"],
  ["told", "when the connection dies during Speak, the words stay on the screen and the page says they are not said yet"],
  ["not-lost", "when the connection is found to be gone, the words are still there and the page says they may not have been said"],
  ["once", "connected again, the reply is said once, and the notice goes away"],
  ["quiet", "after that it is not said a second time"],
];
const FLAG_STATES = [["flag-off", false], ["flag-on", true]];

export const name = "reply-survives";
export const checks = FLAG_STATES.flatMap(([flag]) => PARTS.map(([id]) => `${name}/${flag}/${id}`));
export const flags = { ...FLAGS, workspace: true, offline_mode: "both, one after the other" };

export async function run({ target, dist, record, out, settings }) {
  for (const [flag, on] of FLAG_STATES) {
    const server = makeServer({ flags: { ...FLAGS, workspace: true, offline_mode: on }, preferences: returningPerson({ theme: settings.theme, ...(settings.textSize ? { text_size: settings.textSize } : {}) }) });
    server.answers = true; // a server that confirms each message, as the WP15 one does
    server.remembers = true;
    server.sounds = true; // and says where the sound of the words went (REVIEW-R70, A1)
    const site = await serveStandIn({ dist, server, seed: { theme: settings.theme } });
    const steps = [];
    let context;
    let page;
    let part = PARTS[0][0];
    const done = async (id, ok, message = "") => {
      const picture = path.join(out, `${record.run_id}-${flag}-${id}.png`);
      await page.screenshot({ path: picture });
      record.check({
        id: `${name}/${flag}/${id}`, items, covers: "part", notCovered, result: ok ? "pass" : "fail",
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
    const said = () => server.spoken.filter((u) => u.text === REPLY).length;
    const played = () => server.played.filter((text) => text === REPLY).length;

    try {
      await target.reach(site.port);
      context = await target.newContext();
      page = await context.newPage();
      const words = page.getByText(REPLY, { exact: true });
      const box = page.getByRole("textbox", { name: "Type what you want to say" });
      const notice = (start) => page.getByRole(/^Still/.test(start) ? "status" : "alert").filter({ hasText: start }).filter({ hasText: REPLY });

      await step("Open the conversation", () => page.goto(`${site.url}/conversation/c1`, { waitUntil: "domcontentloaded", timeout: 60000 }));
      await box.waitFor({ state: "visible", timeout: 60000 });
      record.found(await target.detect(page));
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
      await Promise.race([again.first().waitFor({ state: "visible", timeout: IN_TIME }), goes(page.getByRole("alert").filter({ hasText: REPLY }))]).catch(() => {});
      if (said() === 0 && (await again.count())) await step("Press the button to say it", () => again.first().click());
      const gone = await goes(page.getByRole("alert").filter({ hasText: REPLY }));
      await done("once", gone && said() === 1 && played() === 1 && (await appears(words)), `said ${said()} times, its sound sent ${played()} times; notice gone: ${gone}`);

      await step("Wait", () => new Promise((r) => { setTimeout(r, QUIET); }));
      await done("quiet", said() === 1 && played() === 1, `said ${said()} times, its sound sent ${played()} times`);
    } catch (ex) {
      if (part) {
        record.check({ id: `${name}/${flag}/${part}`, items, covers: "part", notCovered, result: "error", steps, message: `${ex.message.split("\n")[0]}${site.failures.length ? `; stand-in: ${site.failures[0]}` : ""}` });
      }
    } finally {
      await page?.close().catch(() => {});
      await context?.close().catch(() => {});
      await site.close();
    }
  }
}
