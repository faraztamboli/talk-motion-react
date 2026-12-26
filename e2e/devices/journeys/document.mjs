/* eslint-env node */
// A made-up PDF is read and explained (checklist N-2): the page says beforehand who it is sent to,
// nothing is sent before the person says so, and a detail that is not in it is marked.
import { makePdf } from "../../journeys/lib.mjs";
import { defineJourney } from "../journey.mjs";

const PAGE = ["City Water", "Your balance of $42.10", "is due December 5, 2026."];
const TEXT = "City Water\nYour balance of $42.10 is due December 5, 2026.";
const WRONG = "December 9, 2026";
const COMPARED = ["date", "time", "amount", "number"];
const about = {
  items: ["N-2"],
  notCovered: "One made-up PDF, and answers that are fixed beforehand: whether a real document is read rightly is not part of this, nor scans, large files or a phone's own file picker.",
  needs: "stand-in",
  why: "the answers of a language service are not the same each time, so the mark cannot be checked in staging",
};
const checked = { checked: true, check_state: "compared", check_reason: null, not_checked: [] };

export default defineJourney({
  name: "document",
  flags: { document_check: true },
  parts: [
    { id: "who", title: "before anything is chosen the page says who the document is sent to", ...about },
    { id: "nothing-sent", title: "choosing the PDF sends nothing", ...about },
    { id: "explained", title: "the explanation is on the screen, with the document sent once", ...about },
    { id: "marked", title: "the date that is not in the document is marked in words", ...about },
  ],
  open: {
    server: {
      documents: {
        info: { available: true, provider: "OpenAI", outside: true, max_pages: 6, max_page_bytes: 921600, max_chars: 20000, checks: COMPARED, check: { version: 2, compared: COMPARED, compared_with: "document_text" } },
        read: () => ({ text: TEXT, unreadable: null, model: "stand-in" }),
        explain: (sent) => ({
          title: "Bill from City Water", summary: `You owe $42.10 for water. Pay it by ${WRONG}.`, actions: [{ what: "Pay $42.10", when: null }], key_facts: [], hard_words: [],
          important: false, unreadable: null, model: "stand-in", text: sent.text ?? TEXT, ...checked,
          unsupported: [{ part: "summary", index: null, kind: "date", value: WRONG }],
        }),
        ask: () => ({ answer: "", model: "stand-in", ...checked, unsupported: [] }),
      },
    },
  },
  async play({ page, site, step, done, appears, visit }) {
    const sent = () => site.server.documentCalls.map(([kind]) => kind).filter((kind) => kind !== "INFO");
    await step("Open Understand a document", () => visit("/explain", page.getByRole("heading", { level: 1, name: "Understand a document" })));
    await done("who", await appears(page.getByText("are sent to OpenAI, an outside company", { exact: false })));

    await step("Choose a PDF of one page", () => page.locator("input[type=file]").first().setInputFiles({ name: "bill.pdf", mimeType: "application/pdf", buffer: makePdf([PAGE]) }));
    const explain = page.getByRole("button", { name: "Explain this page", exact: true });
    await explain.and(page.locator(":enabled")).waitFor({ state: "visible", timeout: 60000 });
    await done("nothing-sent", (await appears(page.getByText("nothing has been sent", { exact: false }))) && sent().length === 0, `sent: ${sent().join(" ")}`);

    await step("Press Explain this page", () => explain.click());
    const there = await appears(page.getByRole("heading", { name: /Bill from City Water/ }));
    await done("explained", there && ["EXPLAIN", "READ EXPLAIN"].includes(sent().join(" ")), `sent: ${sent().join(" ")}; on the screen: ${there}`);
    await done("marked", await appears(page.getByText(/Check the original\./).filter({ hasText: WRONG })));
  },
});
