/* eslint-env node */
// Journey N: delete a conversation, change what is kept: history and privacy (Deaf-first WP13,
// flag history_privacy on). The program's journey N; it was first written as "H", which is the
// program's letter for another journey.
//   list     the person's conversations: who they were with, what is true of each in words; more
//            are shown from where the page ended; search says where it found the words;
//   mine     a title and a note only this person sees, a bookmark, "bookmarked only";
//   delete   before anything is deleted the page says what that does (for everyone, or only this
//            person's list), for one and for several; Cancel changes nothing;
//   privacy  /me/privacy states the numbers the server gives; a shorter time is saved only after
//            the page said how many conversations that deletes; a copy of the data is a file on
//            this device; the request to delete the account can be made and taken back, and the
//            time said for it is the privacy policy's;
//   notkept  "Do not keep this conversation" on the start page is unticked, is asked of the
//            server only when ticked, is not among the choices kept for next time, and the
//            conversation says so with the minutes, also after it ended;
//   off      with the flag off: the list as before, no privacy page, no such choice.
// The server here is a stand-in (lib.mjs). Not covered: the real API and these pages together,
// a real phone, a screen reader, and whether the sentences are the ones people want (Deaf and
// hard of hearing reviewers).
// Usage: node journey-n.mjs <webUrl> <outDir>
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("N", OUT);
const { record, note, finish } = recorder;

const ON = { ...FLAGS, workspace: true, history_privacy: true };
const THEME_PREFS = { light: {}, dark: { theme: "dark" }, "high-contrast": { contrast: "high" } };
const ME = 1; // the stand-in's signed-in person (lib.mjs)

const people = (...names) => [
  { participant_id: "p-me", display_name: "Sam", user_id: ME },
  ...names.map((n, i) => ({ participant_id: `p-${i}`, display_name: n, user_id: `u-${n.toLowerCase()}` })),
];
const conversation = (id, day, extra = {}) => ({
  id,
  status: "ended",
  started_at: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`,
  ended_at: `2026-12-${String(day).padStart(2, "0")}T10:12:00Z`,
  owner_id: ME,
  settings: {},
  temporary: false,
  delete_after: null,
  words_deleted_at: null,
  participants: people("Dana"),
  ...extra,
});

/** 23 conversations, newest first: more than one page of 20. */
function history() {
  const rows = [
    { conversation: conversation("c-pharmacy", 24), is_owner: true, words: ["Your refill is ready on Friday.", "Thank you."] },
    { conversation: conversation("c-theirs", 23, { owner_id: "u-riley", participants: people("Riley") }), is_owner: false, words: ["See you at the meeting."] },
    { conversation: conversation("c-long", 22, { participants: people("Bartholomew Featherstonehaugh-Montgomery", "Wilhelmina Vanderbilt-Rosenkrantz") }), is_owner: true, mine: { title: "A very long title that has to wrap on a small phone without being cut off anywhere at all", note: "A note.\nOn two lines.", bookmarked: false }, words: [] },
    { conversation: conversation("c-private", 21, { settings: { private: true }, words_deleted_at: "2026-12-21T10:27:00Z" }), is_owner: true, words: [] },
  ];
  for (let day = 20; rows.length < 23; day -= 1) {
    rows.push({ conversation: conversation(`c-${day}`, Math.max(1, day), { participants: people("Pat") }), is_owner: true, words: ["Good morning."] });
  }
  return rows;
}
const PRIVACY = {
  keep_conversations_days: null,
  keep_choices: [30, 90, 365],
  covered: 21,
  older_than: { 30: 4, 90: 1, 365: 0 },
  backup_days: 41, // not the usual 35: a number written into a page would show
  not_kept_minutes: 15,
  not_kept_idle_minutes: 60,
  deletion_answer_days: 30,
  deletion_request: null,
};

// Two things axe-core reports that are not counted, and why:
// - one-letter words inside a caption can be tapped and are narrower than 24 px; WCAG 2.5.8
//   excepts a target inside a sentence and axe-core applies that to links only (as in journeys
//   S, W and C);
// - a control that is partly under the bar at the top of the page at the moment of the scan
//   ("partially obscured"): the page scrolls under that bar, so which control is there depends
//   on where the page was scrolled to. Each time one is left out, a note says so.
const sift = (violations, where, what) => violations
  .map((v) => {
    if (v.id !== "target-size") return v;
    const under = v.nodes.filter((n) => /partially obscured/.test(n.why));
    if (under.length) note(where, `${what}: a control partly under the top bar was not counted`, under.map((n) => n.target).join(", "));
    return { ...v, nodes: v.nodes.filter((n) => !/\.conv-text > \.conv-word|\.conv-word\[/.test(n.target) && !/partially obscured/.test(n.why)) };
  })
  .filter((v) => v.id !== "target-size" || v.nodes.length > 0);
const scan = async (page, where, what) => {
  const found = sift(await axe(page), where, what);
  record(where, `${what}: no axe-core WCAG A/AA violation`, found.length === 0, axeText(found));
};
const status = async (page, root) => (await page.locator(`${root} [role=status]`).innerText()).replace(/\s+/g, " ").trim();
const statusIs = async (page, root, text) => {
  await page.waitForFunction(([sel, want]) => (document.querySelector(sel)?.textContent || "").replace(/\s+/g, " ").trim() === want, [`${root} [role=status]`, text], { timeout: 8000 }).catch(() => {});
  return status(page, root);
};
const row = (page, title) => page.locator(".hist-item").filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) });
const titles = async (page) => (await page.locator(".hist-item__title").allInnerTexts()).map((s) => s.trim());
/** Everything a finger presses on the page: at least 44 px high, and inside the screen sideways. */
const targets = (page, root) => page.locator(`${root} button, ${root} label.hist-check, ${root} .priv-choice label, ${root} a.hist-link, ${root} label.conv-check`).evaluateAll((els) => els
  .map((el) => {
    const r = el.getBoundingClientRect();
    return { name: (el.innerText || el.getAttribute("aria-label") || el.querySelector("input")?.getAttribute("aria-label") || "").trim().slice(0, 30), h: Math.round(r.height), w: Math.round(r.width), on: r.left >= -1 && r.right <= innerWidth + 1 };
  })
  .filter((b) => b.h > 0)
  .filter((b) => b.h < 44 || b.w < 44 || !b.on));
const question = (page) => page.getByRole("alertdialog");
const answer = async (page, name) => {
  await question(page).getByRole("button", { name, exact: true }).click();
  await page.waitForTimeout(250);
};

async function list(browser, { width, height, theme }) {
  const where = `${width} ${theme}`;
  const server = makeServer({ flags: ON, preferences: returningPerson(THEME_PREFS[theme]), history: history(), privacy: PRIVACY });
  const { context, page } = await openPerson(browser, { width, height, theme, server });
  try {
    await goto(page, WEB, "/conversation/history", ".hist-list");
    const shown = await page.evaluate(() => document.documentElement.dataset.theme);
    record(where, `the page is in the ${theme} theme`, shown === theme, String(shown));
    record(where, "one level 1 heading: My conversations", (await page.locator("h1").count()) === 1 && /My conversations/.test(await page.locator("h1").innerText()));
    record(where, "the first 20 are shown, and the page says there are more", (await page.locator(".hist-item").count()) === 20 && (await statusIs(page, ".hist-root", "Showing 20 conversations. There are more.")) === "Showing 20 conversations. There are more.", await status(page, ".hist-root"));
    const first = (await titles(page)).slice(0, 4);
    record(where, "a conversation without a title is named by who it was with; never by the person reading", first[0] === "With Dana" && first[1] === "With Riley" && !first.some((t) => /Sam/.test(t)), first.join(" | "));
    const theirs = (await row(page, "With Riley").innerText()).replace(/\s+/g, " ");
    record(where, "one someone else started says so and offers 'Remove from my list', not 'Delete'", /Started by someone else/.test(theirs) && /Remove from my list/.test(theirs) && !/\bDelete\b/.test(theirs), theirs.slice(0, 200));
    const priv = (await page.locator(".hist-item").nth(3).innerText()).replace(/\s+/g, " ");
    record(where, "a private-mode conversation says its words are deleted and takes no title or note", /Private mode/.test(priv) && /Words deleted/.test(priv) && /no title or note/.test(priv) && !/Save transcript/.test(priv), priv.slice(0, 220));
    record(where, "everything a finger presses is at least 44 px and inside the screen", (await targets(page, ".hist-root")).length === 0, JSON.stringify(await targets(page, ".hist-root")).slice(0, 400));
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "the list: no text is cut off", page);
    await scan(page, where, "The list");
    await page.screenshot({ path: path.join(OUT, `N-list-${width}-${theme}.png`), fullPage: true });

    // ---- more
    await page.getByRole("button", { name: "Show more" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".hist-item").length === 23, null, { timeout: 8000 }).catch(() => {});
    const asked = server.historyCalls.filter((c) => c[0] === "GET").at(-1)[1];
    record(where, "Show more adds the rest after what is there, from where the page ended", (await page.locator(".hist-item").count()) === 23 && asked.cursor === "20" && (await page.getByRole("button", { name: "Show more" }).count()) === 0, JSON.stringify(asked));
    record(where, "and the page says how many are shown now", (await statusIs(page, ".hist-root", "Showing 23 conversations.")) === "Showing 23 conversations.", await status(page, ".hist-root"));

    // ---- search
    await page.getByLabel("Search for").fill("refill");
    const before = server.historyCalls.length;
    await page.waitForTimeout(400);
    record(where, "typing asks the server nothing; only Search does", server.historyCalls.length === before);
    await page.locator(".hist-search").getByRole("button", { name: "Search", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".hist-item").length === 1, null, { timeout: 8000 }).catch(() => {});
    const found = (await page.locator(".hist-item").first().innerText().catch(() => "")).replace(/\s+/g, " ");
    record(where, "search says where it found the words, and shows them", /Found in what was said\./.test(found) && /Your refill is ready on Friday\./.test(found) && (await page.locator(".hist-item").count()) === 1, found.slice(0, 240));
    record(where, "and says how many it found", (await statusIs(page, ".hist-root", "Showing 1 conversation.")) === "Showing 1 conversation.", await status(page, ".hist-root"));
    await scan(page, where, "A search result");
    await page.getByLabel("Search for").fill("zebra");
    await page.locator(".hist-search").getByRole("button", { name: "Search", exact: true }).click();
    await page.getByText("No conversation matches what you asked for.").waitFor({ timeout: 8000 }).catch(() => {});
    record(where, "nothing found: said in words, with a way back to everything", (await page.getByText("No conversation matches what you asked for.").count()) === 1 && (await page.getByRole("button", { name: "Show all" }).count()) >= 1);
    await page.getByRole("button", { name: "Show all" }).first().click();
    await page.waitForFunction(() => document.querySelectorAll(".hist-item").length === 20, null, { timeout: 8000 }).catch(() => {});
    record(where, "Show all brings the list back and empties the search box", (await page.locator(".hist-item").count()) === 20 && (await page.getByLabel("Search for").inputValue()) === "");

    // ---- a title and a note of my own, a bookmark
    await row(page, "With Dana").getByRole("button", { name: "Title and note" }).click();
    const form = page.getByRole("form", { name: "Your title and note for: With Dana" });
    await form.waitFor({ timeout: 8000 });
    record(where, "the form says only this person sees them", /Only you see these\. The other people in the conversation do not\./.test(await form.innerText()));
    record(where, "the form: nothing scrolls sideways", (await sideways(page)) <= 1);
    await scan(page, where, "Title and note form");
    await form.getByLabel("Title").fill("Pharmacy, Thursday");
    await form.getByLabel("Note").fill("Ask about the refill.");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await row(page, "Pharmacy, Thursday").waitFor({ timeout: 8000 }).catch(() => {});
    const marked = server.historyCalls.find((c) => c[0] === "MARK");
    const mine = (await row(page, "Pharmacy, Thursday").innerText().catch(() => "")).replace(/\s+/g, " ");
    record(where, "saved: the title names the conversation, the note is shown, who it was with stays", Boolean(marked) && marked[1] === "c-pharmacy" && marked[2].title === "Pharmacy, Thursday" && /My note: Ask about the refill\./.test(mine) && /With Dana/.test(mine), mine.slice(0, 200));
    const star = row(page, "Pharmacy, Thursday").getByRole("button", { name: "Bookmark" });
    await star.click();
    await page.waitForFunction(() => document.querySelector(".hist-item [aria-pressed=true]"), null, { timeout: 8000 }).catch(() => {});
    record(where, "Bookmark is a button that says whether it is on, and the conversation says Bookmarked in words", (await star.getAttribute("aria-pressed")) === "true" && /Bookmarked/.test(await row(page, "Pharmacy, Thursday").locator(".hist-item__tags").innerText()));
    await page.getByRole("checkbox", { name: "Bookmarked only" }).check();
    await page.locator(".hist-search").getByRole("button", { name: "Search", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".hist-item").length === 1, null, { timeout: 8000 }).catch(() => {});
    record(where, "Bookmarked only shows the one", (await titles(page)).join("|") === "Pharmacy, Thursday", (await titles(page)).join("|"));
    await page.getByRole("button", { name: "Show all" }).first().click();
    await page.waitForFunction(() => document.querySelectorAll(".hist-item").length === 20, null, { timeout: 8000 }).catch(() => {});
    // opened again: the title and the bookmark are still there
    await goto(page, WEB, "/conversation/history", ".hist-list");
    record(where, "opened again: the title, the note and the bookmark are still there", /My note: Ask about the refill\./.test(await row(page, "Pharmacy, Thursday").innerText().catch(() => "")) && (await row(page, "Pharmacy, Thursday").getByRole("button", { name: "Bookmark" }).getAttribute("aria-pressed").catch(() => "")) === "true");

    // ---- delete one
    const deleteOne = row(page, "Pharmacy, Thursday").getByRole("button", { name: "Delete", exact: true });
    await deleteOne.click();
    await question(page).waitFor({ timeout: 8000 });
    const asks = (await question(page).innerText()).replace(/\s+/g, " ");
    record(where, "before deleting one I started, the page says it is deleted for everyone, and about backups", /Delete this conversation and everything said in it\?/.test(asks) && /1 you started: deleted for everyone in them, with everything that was said\./.test(asks) && /nightly backups are gone within 41 days/.test(asks) && !/someone else started/.test(asks), asks);
    const box = await question(page).boundingBox();
    record(where, "the question is inside the screen", Boolean(box) && box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0, JSON.stringify(box));
    await scan(page, where, "The question before deleting");
    await page.keyboard.press("Escape");
    // The question closes with an animation and focus returns when it has gone. How long that
    // takes depends on the machine, so this waits for both (the check below still fails when
    // either never happens).
    await question(page).waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
    await page.waitForFunction((el) => el === document.activeElement, await deleteOne.elementHandle(), { timeout: 5000 }).catch(() => {});
    record(where, "Escape closes the question, deletes nothing, and focus is back on Delete", (await question(page).count()) === 0 && !server.historyCalls.some((c) => c[0] === "DELETE") && (await deleteOne.evaluate((el) => el === document.activeElement)));

    await row(page, "With Riley").getByRole("button", { name: "Remove from my list" }).click();
    await question(page).waitFor({ timeout: 8000 });
    const asksTheirs = (await question(page).innerText()).replace(/\s+/g, " ");
    record(where, "before removing one someone else started, the page says it stays for the other people", /Take this conversation out of your list\?/.test(asksTheirs) && /1 someone else started: only taken out of your list\. They stay for the other people\./.test(asksTheirs) && !/deleted for everyone/.test(asksTheirs), asksTheirs);
    await answer(page, "Remove from my list");
    await page.waitForFunction(() => ![...document.querySelectorAll(".hist-item__title")].some((h) => h.textContent.includes("With Riley")), null, { timeout: 8000 }).catch(() => {});
    // The line is written a moment after the row has gone (REVIEW-R66: reading it at once read
    // the line from before). This waits for the line to say what happened; the check below
    // still fails when it never does.
    await page.waitForFunction(() => /^1 removed from your list\./.test(document.querySelector(".hist-root [role=status]")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
    const said = await status(page, ".hist-root");
    record(where, "done: it is gone from the list, and the page says what happened and what is left", !(await titles(page)).includes("With Riley") && /^1 removed from your list\. Showing \d+ conversations/.test(said), said);
    const onLine = () => page.waitForFunction(() => document.activeElement?.matches(".hist-root [role=status]"), null, { timeout: 5000 }).then(() => true, () => false);
    record(where, "after it, focus is on the line that says what happened, not at the top of the page (R66-W2)", await onLine(), await page.evaluate(() => document.activeElement?.className || document.activeElement?.tagName));

    // ---- several at once
    await row(page, "Pharmacy, Thursday").getByRole("checkbox").check();
    await page.locator(".hist-item").nth(2).getByRole("checkbox").check();
    const bulk = page.getByRole("button", { name: "Delete selected (2)" });
    record(where, "two chosen: the button says how many", (await bulk.count()) === 1);
    await bulk.click();
    await question(page).waitFor({ timeout: 8000 });
    const asksTwo = (await question(page).innerText()).replace(/\s+/g, " ");
    record(where, "before deleting several, the page says how many and what it does", /Delete 2 selected\?/.test(asksTwo) && /2 you started: deleted for everyone in them/.test(asksTwo), asksTwo);
    await answer(page, "Delete");
    await page.waitForFunction(() => /^2 deleted\./.test(document.querySelector(".hist-root [role=status]")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
    const gone = server.historyCalls.filter((c) => c[0] === "DELETE").at(-1);
    record(where, "done: the server was asked for exactly those two, and the page says 2 deleted", Boolean(gone) && gone[1].length === 2 && gone[1].includes("c-pharmacy") && /^2 deleted\. Showing/.test(await status(page, ".hist-root")), `${JSON.stringify(gone)} ${await status(page, ".hist-root")}`);
    record(where, "nothing is left chosen", (await page.getByRole("button", { name: "Delete selected (0)" }).isDisabled()));
    // "Delete selected" is switched off now and cannot take focus back (R66-W2).
    record(where, "after deleting several, focus is on the line that says what happened", await onLine(), await page.evaluate(() => document.activeElement?.className || document.activeElement?.tagName));

    // ---- keyboard: from that line, back to the search box
    let reached = false;
    let presses = 0;
    for (; presses < 12 && !reached; presses += 1) {
      await page.keyboard.press("Shift+Tab");
      reached = await page.evaluate(() => Boolean(document.activeElement?.closest(".hist-search")) && document.activeElement.type === "text");
    }
    const onSearch = reached && (await page.evaluate(() => document.activeElement.labels?.[0]?.textContent || ""));
    record(where, "from there the keyboard reaches the search box, which is named 'Search for', in a few presses", onSearch === "Search for", `${onSearch} after ${presses} presses of Shift+Tab`);
    await page.keyboard.type("refill");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelectorAll(".hist-item").length <= 1 && /No conversation matches|Showing 1 /.test(document.querySelector(".hist-root [role=status]")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
    record(where, "Enter in the search box searches", server.historyCalls.filter((c) => c[0] === "GET").at(-1)[1].q === "refill", JSON.stringify(server.historyCalls.filter((c) => c[0] === "GET").at(-1)[1]));

    // ---- the list cannot be loaded
    server.historyDown = true;
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByText("Your conversations could not be loaded.").waitFor({ timeout: 20000 }).catch(() => {});
    record(where, "no connection: the page says the list could not be loaded and offers Try again", (await page.getByText("Your conversations could not be loaded.").count()) === 1 && (await page.getByRole("button", { name: "Try again" }).count()) === 1);
    await scan(page, where, "The list could not be loaded");
    server.historyDown = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.locator(".hist-list").waitFor({ timeout: 8000 }).catch(() => {});
    record(where, "Try again loads it", (await page.locator(".hist-item").count()) > 0);
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

async function privacy(browser, { width, height, theme }) {
  const where = `${width} ${theme} privacy`;
  const server = makeServer({ flags: ON, preferences: returningPerson(THEME_PREFS[theme]), history: history(), privacy: PRIVACY });
  const { context, page } = await openPerson(browser, { width, height, theme, server });
  const section = (name) => page.getByRole("region", { name, exact: true });
  try {
    await goto(page, WEB, "/me/privacy", ".priv-section");
    record(where, "one level 1 heading: Privacy and my data", (await page.locator("h1").count()) === 1 && /Privacy and my data/.test(await page.locator("h1").innerText()));
    const all = (await page.locator(".priv-root").innerText()).replace(/\s+/g, " ");
    record(where, "backups: every night, kept 41 days, the server's number", /makes a backup copy every night and keeps each one for 41 days\. Something you delete is gone from TalkMotion at once, and from the last backup that holds it within 41 days\./.test(all) && !/35 days/.test(all), all.slice(0, 200));
    record(where, "how long: counted from the end of a conversation; an open one is deleted too; only my own bookmark keeps one (R63-W3)", /The time is counted from when a conversation ended\. One that was never ended is counted from the last thing said in it, or from when it started if nothing was said\./.test(all) && /That includes one that is still open\./.test(all) && /Only your own bookmark does this: another person's bookmark does not keep a conversation you started\./.test(all));
    record(where, "not kept: deleted 15 minutes after it ends; ended after 60 minutes with nothing said", /deleted for everyone in it 15 minutes after it ends/.test(all) && /nothing is said for 60 minutes, it is ended for you/.test(all));
    record(where, "the copy: what is not in it is listed, six things", (await section("A copy of my data").locator("li").count()) === 6);
    record(where, "deleting the account: a person carries it out; the time is the privacy policy's 30 days; no e-mail", /A person at TalkMotion carries it out: it does not happen by itself\./.test(all) && /Our privacy policy says a request like this is answered within 30 days\. No e-mail is sent about it\./.test(all));
    record(where, "everything a finger presses is at least 44 px and inside the screen", (await targets(page, ".priv-root")).length === 0, JSON.stringify(await targets(page, ".priv-root")).slice(0, 400));
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "no text is cut off", page);
    await scan(page, where, "The privacy page");
    await page.screenshot({ path: path.join(OUT, `N-privacy-${width}-${theme}.png`), fullPage: true });

    // ---- how long
    const keep = section("How long my conversations are kept");
    record(where, "four choices; 'Until I delete them' is chosen; Save has nothing to save", (await keep.getByRole("radio").count()) === 4 && (await keep.getByRole("radio", { name: "Until I delete them" }).isChecked()) && (await keep.getByRole("button", { name: "Save", exact: true }).isDisabled()));
    await keep.getByRole("radio", { name: "30 days" }).check();
    const warn = (await keep.getByRole("note").innerText().catch(() => "")).replace(/\s+/g, " ");
    record(where, "choosing 30 days saves nothing yet and says how many conversations it would delete", !server.privacyCalls.some((c) => c[0] === "PUT") && warn === "With 30 days, 4 conversations are older than that and will be deleted within about a minute of saving.", warn);
    await scan(page, where, "A shorter time chosen");
    await keep.getByRole("button", { name: "Save", exact: true }).click();
    await question(page).waitFor({ timeout: 8000 });
    const asks = (await question(page).innerText()).replace(/\s+/g, " ");
    record(where, "Save asks first: how many, for everyone, cannot be undone", /Delete 4 conversations now\?/.test(asks) && /They are deleted for everyone in them\. This cannot be undone\./.test(asks) && !server.privacyCalls.some((c) => c[0] === "PUT"), asks);
    await answer(page, "Cancel");
    record(where, "Cancel saves nothing", !server.privacyCalls.some((c) => c[0] === "PUT"));
    await keep.getByRole("button", { name: "Save", exact: true }).click();
    await question(page).waitFor({ timeout: 8000 });
    await answer(page, "Save and delete them");
    const saved = await statusIs(page, ".priv-root", "Saved. Conversations you started are kept for 30 days.");
    const put = server.privacyCalls.find((c) => c[0] === "PUT");
    record(where, "confirmed: the server is told 30 days, and the page says it is saved", Boolean(put) && put[2].keep_conversations_days === 30 && saved === "Saved. Conversations you started are kept for 30 days.", `${JSON.stringify(put)} ${saved}`);
    record(where, "and shows what the server now says: 17 conversations", /This is about 17 conversations now\./.test(await keep.innerText()));

    // ---- a copy
    const [file] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }).catch(() => null),
      section("A copy of my data").getByRole("button", { name: "Download a copy of my data" }).click(),
    ]);
    const copied = await statusIs(page, ".priv-root", "Your copy is saved on this device. It has 23 conversations in it.");
    record(where, "the copy is a file on this device, and the page says how many conversations are in it", Boolean(file) && /^talkmotion-my-data-\d{4}-\d{2}-\d{2}\.json$/.test(file.suggestedFilename()) && copied === "Your copy is saved on this device. It has 23 conversations in it.", `${file?.suggestedFilename()} ${copied}`);

    // ---- asking to delete the account
    const del = section("Delete my account");
    await del.getByRole("button", { name: "Ask to delete my account" }).click();
    await question(page).waitFor({ timeout: 8000 });
    const asksDel = (await question(page).innerText()).replace(/\s+/g, " ");
    record(where, "asking is asked for twice, and the question says a person will do it", /Ask TalkMotion to delete your account\?/.test(asksDel) && /A person at TalkMotion will delete your account/.test(asksDel) && !server.privacyCalls.some((c) => c[0] === "POST"), asksDel);
    await answer(page, "Ask to delete it");
    await del.getByRole("note").waitFor({ timeout: 8000 }).catch(() => {});
    const noteText = (await del.getByRole("note").innerText().catch(() => "")).replace(/\s+/g, " ");
    record(where, "asked: the page says when, and that it has not been carried out yet", /^You asked on .+\. It has not been carried out yet\.$/.test(noteText) && server.privacyCalls.filter((c) => c[0] === "POST").length === 1, noteText);
    record(where, "with the request shown: nothing scrolls sideways", (await sideways(page)) <= 1);
    await scan(page, where, "A request to delete the account is open");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".priv-section").first().waitFor({ timeout: 20000 });
    record(where, "opened again: the request is still shown", (await section("Delete my account").getByRole("note").count()) === 1);
    await section("Delete my account").getByRole("button", { name: "Take back my request" }).click();
    await section("Delete my account").getByRole("button", { name: "Ask to delete my account" }).waitFor({ timeout: 8000 }).catch(() => {});
    record(where, "taken back: the server is told, and the page offers to ask again", server.privacyCalls.some((c) => c[0] === "DELETE") && (await section("Delete my account").getByRole("button", { name: "Ask to delete my account" }).count()) === 1 && (await section("Delete my account").getByRole("note").count()) === 0);

    // ---- found from Me
    await goto(page, WEB, "/me", "h1");
    const link = page.getByRole("link", { name: /Privacy and my data/ }).first();
    record(where, "the Me page lists Privacy and my data", (await link.count()) === 1 && /\/me\/privacy$/.test((await link.getAttribute("href")) || ""));
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

async function notKept(browser, { width, height, theme }) {
  const where = `${width} ${theme} not kept`;
  const server = makeServer({ flags: ON, preferences: returningPerson(THEME_PREFS[theme]), history: [], privacy: PRIVACY });
  const { context, page } = await openPerson(browser, { width, height, theme, server });
  try {
    await goto(page, WEB, "/conversation", ".conv-choice");
    const box = page.getByRole("checkbox", { name: "Do not keep this conversation" });
    await box.waitFor({ timeout: 20000 });
    const help = (await page.locator("#conv-not-kept-help").innerText()).replace(/\s+/g, " ");
    record(where, "the choice is there, unticked, and says what it means", !(await box.isChecked()) && /It is deleted for everyone in it a few minutes after it ends, with everything that was said\. It will not be in your conversations afterwards\. The other person is told too\./.test(help), help);
    record(where, "its label is at least 44 px high and inside the screen", (await targets(page, ".conv-not-kept-choice")).length === 0, JSON.stringify(await targets(page, ".conv-not-kept-choice")));
    record(where, "Start page: nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "Start page: no text is cut off", page);
    await scan(page, where, "Start page with the choice");
    await page.screenshot({ path: path.join(OUT, `N-start-${width}-${theme}.png`), fullPage: true });

    // an ordinary conversation first: for the room the captions have without the note
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForSelector(".conv-captions");
    await page.waitForTimeout(500);
    const roomBefore = Math.round((await page.locator(".conv-captions").boundingBox()).height);
    record(where, "unticked: the server is not asked for it, and the conversation says nothing about keeping", !("temporary" in server.created[0]) && (await page.locator(".conv-not-kept").count()) === 0, JSON.stringify(server.created[0]));

    await goto(page, WEB, "/conversation", ".conv-choice");
    await box.waitFor({ timeout: 20000 });
    record(where, "the next time it is unticked again", !(await box.isChecked()));
    await box.check();
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForSelector(".conv-captions");
    const line = page.locator(".conv-not-kept");
    await line.waitFor({ timeout: 8000 }).catch(() => {});
    record(where, "ticked: the server is asked for a conversation that is not kept", server.created[1]?.temporary === true, JSON.stringify(server.created[1]));
    const kept = await page.evaluate(() => localStorage.getItem("tm_conv_last_setup"));
    record(where, "the choice is not among those kept for next time", !/temporary|notKept/i.test(kept || ""), String(kept));
    const said = (await line.innerText().catch(() => "")).replace(/\s+/g, " ");
    // On a small phone the short sentence, so the note is one line; elsewhere the whole one.
    const small = width <= 480 || height <= 640;
    const want = small ? "Not kept: deleted 15 minutes after it ends." : "Not kept: this conversation is deleted for everyone in it 15 minutes after it ends.";
    record(where, `the conversation says so, with the server's minutes (${small ? "the short sentence" : "the whole sentence"})`, said === want, said);
    const where2 = await line.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { on: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth + 1, font: parseFloat(getComputedStyle(el).fontSize), h: Math.round(r.height) };
    }).catch(() => null);
    record(where, "the sentence is whole on the screen, at 14 px or larger", Boolean(where2) && where2.on && where2.font >= 14, JSON.stringify(where2));
    if (small) record(where, "on a small phone the note is one line", Boolean(where2) && where2.h <= 36, JSON.stringify(where2));
    await page.waitForTimeout(500);
    const roomAfter = Math.round((await page.locator(".conv-captions").boundingBox()).height);
    note(where, "room for captions with the note", `${roomAfter} px high (${roomBefore} px in an ordinary conversation; the note is ${where2?.h} px)`);
    record(where, "the captions keep at least 120 px with the note there", roomAfter >= 120, `${roomAfter} px`);
    server.say(1, "Good morning. How can I help you today?");
    await page.locator(".conv-caption").filter({ hasText: "Good morning." }).first().waitFor({ timeout: 8000 }).catch(() => {});
    record(where, "a caption is shown below the note", (await page.locator(".conv-caption").filter({ hasText: "Good morning." }).count()) >= 1);
    record(where, "Conversation: nothing scrolls sideways", (await sideways(page)) <= 1);
    await scan(page, where, "A conversation that is not kept");
    await page.screenshot({ path: path.join(OUT, `N-notkept-${width}-${theme}.png`) });

    // ---- the end
    server.socket.send(JSON.stringify({ id: "end", type: "conversation.ended", conversation_id: "c1", payload: {} }));
    await page.getByText("This conversation has ended").waitFor({ timeout: 8000 });
    const end = (await page.locator(".conv-root").innerText()).replace(/\s+/g, " ");
    record(where, "ended: the page says it is deleted 15 minutes after it ended, and that a transcript can be saved now", /This conversation is not kept\. It is deleted for everyone in it 15 minutes after it ended\. Save a transcript now if you want one\./.test(end) && (await page.getByRole("button", { name: /Save transcript/ }).count()) === 1, end.slice(0, 260));
    await scan(page, where, "The end of a conversation that is not kept");
    record(where, "The end: nothing scrolls sideways", (await sideways(page)) <= 1);
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/** With the flag off nothing of this is there. */
async function flagOff(browser, { width, height }) {
  const where = `${width} flag off`;
  const server = makeServer({ flags: { ...FLAGS, workspace: true }, preferences: returningPerson(), history: history(), privacy: null });
  const { context, page } = await openPerson(browser, { width, height, server });
  try {
    await goto(page, WEB, "/conversation/history", "h1");
    await page.waitForTimeout(800);
    record(where, "the list is the one from before: no search, and the new route is not asked", (await page.getByRole("search").count()) === 0 && !server.historyCalls.length && (await page.locator(".hist-list").count()) === 0);
    await goto(page, WEB, "/conversation", ".conv-choice");
    await page.waitForTimeout(500);
    record(where, "the start page has no 'Do not keep this conversation'", (await page.getByRole("checkbox", { name: "Do not keep this conversation" }).count()) === 0);
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForSelector(".conv-captions");
    record(where, "a conversation is asked for as before", server.created.length === 1 && !("temporary" in server.created[0]), JSON.stringify(server.created[0]));
    await page.goto(`${WEB}/me/privacy`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(2500);
    record(where, "there is no privacy page, and the server is not asked for one", (await page.locator(".priv-root").count()) === 0 && !server.privacyCalls.length);
    await goto(page, WEB, "/me", "h1");
    record(where, "the Me page does not list it", (await page.getByRole("link", { name: /Privacy and my data/ }).count()) === 0);
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/**
 * REVIEW-R63: a search for one letter (R63-N1), and deleting everything that is shown while the
 * server has more (R63-W2: the page said "No conversations yet." with no way to the rest).
 */
async function allShownDeleted(browser, { width, height, theme }) {
  const where = `${width} ${theme} all shown deleted`;
  const server = makeServer({ flags: ON, preferences: returningPerson(THEME_PREFS[theme]), history: history(), privacy: PRIVACY });
  const { context, page } = await openPerson(browser, { width, height, theme, server });
  const asked = () => server.historyCalls.filter((c) => c[0] === "GET");
  try {
    await goto(page, WEB, "/conversation/history", ".hist-list");
    await statusIs(page, ".hist-root", "Showing 20 conversations. There are more.");

    // ---- one letter
    const before = asked().length;
    await page.getByLabel("Search for").fill("a");
    await page.locator(".hist-search").getByRole("button", { name: "Search", exact: true }).click();
    const refused = "Type two letters or more to search. Nothing was searched for.";
    const told = await statusIs(page, ".hist-root", refused);
    record(where, "a search for one letter is not sent: the page says so, marks the box, and the list stays as it was", told === refused && asked().length === before && (await page.locator(".hist-item").count()) === 20 && (await page.getByLabel("Search for").getAttribute("aria-invalid")) === "true", `${told} | asked ${asked().length - before} more`);
    await scan(page, where, "A one-letter search refused");
    await page.screenshot({ path: path.join(OUT, `N-one-letter-${width}-${theme}.png`) });
    await page.getByLabel("Search for").fill("");
    const back = await statusIs(page, ".hist-root", "Showing 20 conversations. There are more.");
    record(where, "typing on takes that message away", back === "Showing 20 conversations. There are more." && (await page.getByLabel("Search for").getAttribute("aria-invalid")) === null, back);

    // ---- everything shown, with 3 more at the server
    await page.getByRole("checkbox", { name: "Select all shown" }).check();
    await page.getByRole("button", { name: "Delete selected (20)" }).click();
    await question(page).waitFor({ timeout: 8000 });
    await answer(page, "Delete");
    const want = "19 deleted. 1 removed from your list. Showing 3 conversations.";
    const after = await statusIs(page, ".hist-root", want);
    const again = asked().at(-1)[1];
    record(where, "all 20 shown deleted: the 3 the server still has are shown, and the page says what happened and what is shown", after === want && (await page.locator(".hist-item").count()) === 3 && (await page.getByText("No conversations yet.").count()) === 0, after);
    record(where, "the list was asked for again from the start, not from the old place", asked().length === before + 1 && !("cursor" in again), JSON.stringify(again));
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await page.screenshot({ path: path.join(OUT, `N-all-shown-deleted-${width}-${theme}.png`) });

    // ---- and the last ones: now there really are none
    await page.getByRole("checkbox", { name: "Select all shown" }).check();
    await page.getByRole("button", { name: "Delete selected (3)" }).click();
    await question(page).waitFor({ timeout: 8000 });
    await answer(page, "Delete");
    await page.getByText("No conversations yet.").waitFor({ timeout: 8000 }).catch(() => {});
    const last = await statusIs(page, ".hist-root", "3 deleted.");
    record(where, "the last ones deleted: the page says there are none, and offers to start one; the server is not asked again", (await page.getByText("No conversations yet.").count()) === 1 && last === "3 deleted." && asked().length === before + 1 && (await page.locator(".hist-empty a.hist-link").count()) === 1, last);
    await scan(page, where, "No conversations left");
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

const browser = await launch();
try {
  await Promise.all([
    allShownDeleted(browser, { width: 390, height: 844, theme: "light" }),
    allShownDeleted(browser, { width: 1440, height: 900, theme: "dark" }),
    list(browser, { width: 320, height: 568, theme: "light" }),
    list(browser, { width: 390, height: 844, theme: "dark" }),
    list(browser, { width: 390, height: 844, theme: "high-contrast" }),
    list(browser, { width: 1440, height: 900, theme: "light" }),
    privacy(browser, { width: 320, height: 568, theme: "light" }),
    privacy(browser, { width: 390, height: 844, theme: "dark" }),
    privacy(browser, { width: 390, height: 844, theme: "high-contrast" }),
    privacy(browser, { width: 1440, height: 900, theme: "light" }),
    notKept(browser, { width: 320, height: 568, theme: "light" }),
    notKept(browser, { width: 390, height: 844, theme: "dark" }),
    notKept(browser, { width: 1440, height: 900, theme: "light" }),
    flagOff(browser, { width: 390, height: 844 }),
  ]);
} finally {
  await browser.close();
}
process.exit(finish());
