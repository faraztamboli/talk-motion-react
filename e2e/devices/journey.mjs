/* eslint-env node */
// How a portable journey is written:
//   - a control is found by its role and its name, a text by its words: what a person has, and
//     what every way of driving a browser can look up;
//   - it waits for what the person would see, never for a number of milliseconds. The one pause
//     (quiet) is to show that nothing happens, which cannot be waited for;
//   - what the server got is asked of the server (site.received), not of the page;
//   - it changes nothing inside the page and reads nothing of the app's own.
//
//   export default defineJourney({
//     name: "show-large",
//     flags: { show_text: true },
//     variants: [{ id: "flag-off", flags: {...} }, ...],      optional: the same, once for each
//     parts: [{ id, title, items: ["E-6"], notCovered: "...", needs: "stand-in" | "keyboard", why }],
//     async play({ page, site, step, done, ... }) { ... await done("shown", true) ... },
//   });
//
// `needs`: a part that cannot be checked everywhere. Where it cannot, it is recorded as "not-run"
// with `why`; it is never left out and never counted as passed. What only shows once the journey is
// under way (a device that is too slow for it) is said with `cannotHere(why)`: the checks that are left
// are recorded as "not-run" with that reason, and the run does not count as passed.
import path from "node:path";

export const QUIET = 2500;
export const IN_TIME = 20000; // for things that take a second or two on a phone
const OPENS = 60000;

/** Waits until the page has stopped scrolling (at most 1.5 s): a picture taken on the way shows bars out of place. */
const atRest = (page) => Promise.resolve().then(() => page.evaluate(() => new Promise((resolve) => {
  const start = performance.now();
  let last = null;
  let same = 0;
  const look = () => {
    same = window.scrollY === last ? same + 1 : 0;
    last = window.scrollY;
    if (same >= 5 || performance.now() - start > 1500) resolve();
    else requestAnimationFrame(look);
  };
  look();
}))).catch(() => {});

class CannotHere extends Error {}

export function defineJourney({ name, build = "app", flags = {}, variants = [{ id: null, flags: {} }], parts, open = {}, play }) {
  const idOf = (variant, part) => [name, variant.id, part.id].filter(Boolean).join("/");
  const missing = (part, { environment, keyboard }) => {
    if (part.needs === "stand-in" && environment !== "stand-in") return part.why || "this needs the stand-in server";
    if (part.needs === "keyboard" && keyboard === false) return "this device has no keyboard with a Tab key";
    return null;
  };
  const about = (part) => ({ items: part.items, covers: "part", notCovered: part.notCovered });

  return {
    name,
    build, // which build it runs on: "app", or "signs" (run.mjs, BUILDS)
    flags,
    /** Every check a run is expected to give, with whether this place and device can give it. */
    checks: (where) => variants.flatMap((v) => parts.map((p) => ({ id: idOf(v, p), ...about(p), cannot: missing(p, where) }))),

    async run({ target, place, record, out, settings }) {
      const where = { environment: place.environment, keyboard: target.keyboard };
      for (const variant of variants) {
        const mine = parts.filter((p) => !missing(p, where));
        if (!mine.length) continue;
        const left = [...mine];
        const steps = [];
        let site;
        let context;
        let page;
        const step = async (words, act) => {
          steps.push(words);
          return act();
        };
        const done = async (id, ok, message = "") => {
          const part = parts.find((p) => p.id === id);
          if (!part) throw new Error(`${name} has no part ${id}`);
          if (!left.includes(part)) return; // not for this place or device
          left.splice(left.indexOf(part), 1);
          const picture = path.join(out, `${record.run_id}-${[variant.id, id].filter(Boolean).join("-")}.png`);
          await atRest(page);
          await page.screenshot({ path: picture });
          record.check({ id: idOf(variant, part), ...about(part), result: ok ? "pass" : "fail", steps: [...steps], message: ok ? "" : message || `not so: ${part.title}`, files: [picture] });
        };
        const seen = (locator, state) => locator.first().waitFor({ state, timeout: IN_TIME }).then(() => true, () => false);

        try {
          site = await place.open({ name, flags: { ...flags, ...variant.flags }, settings, ...open });
          await target.reach(site.port);
          context = await target.newContext();
          await site.enter(context);
          page = await context.newPage();
          await play({
            page, site, target, settings, step, done,
            can: (id) => mine.some((p) => p.id === id),
            cannotHere: (why) => { throw new CannotHere(why); },
            appears: (locator) => seen(locator, "visible"),
            goes: (locator) => seen(locator, "hidden"),
            quiet: () => new Promise((r) => { setTimeout(r, QUIET); }),
            /** Opens an address and waits for `first`, which the page shows when it is ready. */
            visit: async (address, first) => {
              await page.goto(site.url + address, { waitUntil: "domcontentloaded", timeout: OPENS });
              await first.first().waitFor({ state: "visible", timeout: OPENS });
              record.found(await target.detect(page));
            },
          });
        } catch (ex) {
          if (ex instanceof CannotHere) {
            left.splice(0).forEach((part) => record.check({ id: idOf(variant, part), ...about(part), result: "not-run", steps: [...steps], message: ex.message }));
            continue; // the finally below still closes everything
          }
          const [part] = left.splice(0, 1);
          const why = `${ex.message.split("\n")[0]}${site?.failures.length ? `; stand-in: ${site.failures[0]}` : ""}`;
          // what was on the screen when it stopped, if there still is one
          const picture = path.join(out, `${record.run_id}-${[variant.id, "stopped"].filter(Boolean).join("-")}.png`);
          const taken = part && page && (await Promise.resolve().then(() => page.screenshot({ path: picture })).then(() => true, () => false));
          if (part) record.check({ id: idOf(variant, part), ...about(part), result: "error", steps: [...steps], message: why, files: taken ? [picture] : [] });
        } finally {
          record.outside(site?.outside || []);
          await page?.close().catch(() => {});
          await context?.close().catch(() => {});
          await site?.close();
        }
      }
    },
  };
}
