/**
 * "Understand a document" (Deaf-first WP14, flag document_check): what the page says about the
 * server's check, as plain functions.
 *
 * The server (server/api/app/services/document_check.py) looks for every date, time, amount of
 * money and long number of the explanation in the document's text, and names the ones that are
 * not there. This file only puts that into words. It decides nothing itself: a detail is marked
 * exactly when the server named it.
 */

/** The server's kinds, as a person would say them. A kind it does not know is "detail". */
export const KIND_WORDS = { date: "date", time: "time", amount: "amount of money", number: "number" };
const KIND_IN_LIST = { date: "date", time: "time", amount: "amount of money", number: "long number" };

export const kindWord = (kind) => KIND_WORDS[kind] || "detail";

/** "date, time, amount of money and long number", from the kinds the server says it looks for. */
export function checkedKinds(checks) {
  const words = (Array.isArray(checks) ? checks : []).map((k) => KIND_IN_LIST[k]).filter(Boolean);
  if (words.length === 0) return "detail";
  if (words.length === 1) return words[0];
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** What the explanation was compared with, by where the document came from. */
export const SOURCE_WORDS = {
  text: "the text you pasted",
  photo: "the text read from your photo",
  pages: "the text read from your pages",
};
export const sourceWords = (source) => SOURCE_WORDS[source] || SOURCE_WORDS.text;

/** The details the server named for one part of the explanation (`index` for a place in a list). */
export function marksFor(unsupported, part, index = null) {
  return (Array.isArray(unsupported) ? unsupported : []).filter(
    (u) => u && u.part === part && (index === null ? u.index === null || u.index === undefined : u.index === index)
  );
}

/** The sentence beside a marked part. Empty when nothing is marked. */
export function markSentence(items, source) {
  const list = (Array.isArray(items) ? items : []).filter((u) => u && typeof u.value === "string" && u.value);
  if (list.length === 0) return "";
  const named = list.map((u) => `\u201c${u.value}\u201d (${kindWord(u.kind)})`);
  if (list.length === 1) return `Check the original. ${named[0]} is not in ${sourceWords(source)}.`;
  return `Check the original. These are not in ${sourceWords(source)}: ${named.join(", ")}.`;
}

/**
 * What the page says about the whole explanation: { level, lines }.
 * level "none": nothing was compared; "ok": compared, nothing named; "marked": some were named.
 */
export function checkSummary(result, { source, checks, provider } = {}) {
  const where = sourceWords(source);
  const kinds = checkedKinds(checks);
  const limits = "This check does not show that the explanation is right. It does not look at names, percentages, short numbers or what the words mean.";
  const reading =
    source === "photo" || source === "pages"
      ? `That text was read from your ${source === "photo" ? "photo" : "pages"} by ${provider || "the language service"}. The reading can be wrong too: compare it with the page.`
      : null;
  if (!result?.checked) {
    return {
      level: "none",
      lines: ["Not checked: there was no text to compare this explanation with. Check every date, time and amount of money in the original."],
    };
  }
  const count = (result.unsupported || []).length;
  const first =
    count === 0
      ? `Checked: every ${kinds} in this explanation is also in ${where}.`
      : count === 1
        ? `1 detail in this explanation is not in ${where}. It is marked \u201cCheck the original\u201d.`
        : `${count} details in this explanation are not in ${where}. They are marked \u201cCheck the original\u201d.`;
  return { level: count === 0 ? "ok" : "marked", lines: [first, limits, reading].filter(Boolean) };
}

/**
 * How long a text is when a form sends it: a browser sends each line break as two characters,
 * and the server counts what it receives.
 */
export const sentLength = (text) => String(text || "").replace(/\r\n|\r|\n/g, "\r\n").length;

/** The pages as one text, each under a line that says which page it is. */
export function pagesText(readings) {
  return (Array.isArray(readings) ? readings : [])
    .map((r, i) => `[Page ${i + 1}]\n${String(r?.text || "").trim()}`)
    .join("\n\n");
}

/** What could not be read, page by page; null when every page was read whole. */
export function unreadableNotes(readings) {
  const notes = (Array.isArray(readings) ? readings : [])
    .map((r, i) => (r?.unreadable ? `Page ${i + 1}: ${r.unreadable}` : null))
    .filter(Boolean);
  return notes.length ? notes.join(" ") : null;
}

/** The explanation as plain text to save, with every mark and what the check did and did not do. */
export function understoodToText(result, answers = [], { source, checks, provider } = {}) {
  const mark = (part, index = null) => {
    const sentence = markSentence(marksFor(result.unsupported, part, index), source);
    return sentence ? [`  [${sentence}]`] : [];
  };
  const lines = [result.title, ...mark("title"), "", result.summary, ...mark("summary"), ""];
  if (result.actions?.length) {
    lines.push("What to do:");
    result.actions.forEach((a, i) => lines.push(`- ${a.what}${a.when ? ` (${a.when})` : ""}`, ...mark("action", i)));
    lines.push("");
  }
  if (result.key_facts?.length) {
    lines.push("Key facts:");
    result.key_facts.forEach((f, i) => lines.push(`- ${f}`, ...mark("key_fact", i)));
    lines.push("");
  }
  if (result.hard_words?.length) {
    lines.push("Words:");
    result.hard_words.forEach((w, i) => lines.push(`- ${w.word}: ${w.meaning}`, ...mark("hard_word", i)));
    lines.push("");
  }
  answers.forEach((qa) => {
    lines.push(`Q: ${qa.question}`, `A: ${qa.answer}`);
    if (qa.checked) {
      const sentence = markSentence(qa.unsupported, source);
      if (sentence) lines.push(`  [${sentence}]`);
    } else {
      lines.push("  [Not checked against the document.]");
    }
    lines.push("");
  });
  lines.push(...checkSummary(result, { source, checks, provider }).lines, "");
  lines.push("Explained by TalkMotion. Check anything important with the sender.");
  return lines.join("\n");
}
