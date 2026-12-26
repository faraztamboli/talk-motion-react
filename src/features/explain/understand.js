/**
 * "Understand a document" (Deaf-first WP14, flag document_check): what the page says about the
 * server's comparison, as plain functions.
 *
 * The server (server/api/app/services/document_check.py) looks for the dates, times, amounts of
 * money and long numbers it recognises in the explanation, and looks for each of them in the
 * document's text. This file only puts its answer into words. It decides nothing itself.
 *
 * Three outcomes are kept apart, for the whole explanation and for each answer (REVIEW-R65):
 *   - the comparison ran to its end ("compared"). Then, detail by detail:
 *       not in the document           -> marked "Check the original"   (`unsupported`)
 *       recognised, but not compared  -> marked "Not checked"          (`not_checked`)
 *       in the document               -> nothing is said about it
 *   - the comparison could not be completed ("incomplete"): nothing counts as compared;
 *   - nothing was compared ("not_compared").
 *
 * What no sentence here may say or suggest: that the explanation is right, that it is complete,
 * or that its meaning was looked at. A comparison that reports nothing means only that the
 * details it recognised are also written in the document.
 */

/** The server's kinds, as a person would say them. A kind it does not know is "detail". */
export const KIND_WORDS = {
  date: "date",
  time: "time",
  amount: "amount of money",
  number: "number",
  percentage: "percentage",
  length_of_time: "length of time",
  year: "year",
  measure: "amount with a unit",
  weekday: "day of the week",
  relative_day: "day counted from today",
  time_zone: "time zone",
};
const KINDS_IN_LIST = { date: "date", time: "time", amount: "amount of money", number: "long number" };

export const kindWord = (kind) => KIND_WORDS[kind] || "detail";

/** "date, time, amount of money or long number", from the kinds the server says it compares. */
export function comparedKinds(kinds) {
  const words = (Array.isArray(kinds) ? kinds : []).map((k) => KINDS_IN_LIST[k]).filter(Boolean);
  if (words.length === 0) return "detail";
  if (words.length === 1) return words[0];
  return `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
}

/** What the explanation was compared with, by where the document came from. */
export const SOURCE_WORDS = {
  text: "the text you pasted",
  photo: "the text read from your photo",
  pages: "the text read from your pages",
};
export const sourceWords = (source) => SOURCE_WORDS[source] || SOURCE_WORDS.text;

/** Why a comparison could not be completed, in words. */
export const STATE_REASON_WORDS = {
  no_document_text: "there was no text of the document to compare with",
  check_failed: "it stopped with an error",
  check_timed_out: "it took too long",
};

/** Why a detail was recognised and not compared, in words. */
export const NOT_CHECKED_REASON_WORDS = {
  kind_not_compared: "this kind of detail is not compared",
  written_in_words: "it is written in words",
  no_currency: "it has no currency",
  unclear: "it is not clear which date it means",
};
const reasonWords = (reason) => NOT_CHECKED_REASON_WORDS[reason] || "it could not be compared";

/**
 * How far the server's comparison went: { state, reason }.
 * state "compared" | "incomplete" | "not_compared". Anything the page does not know is
 * "incomplete": an answer that cannot be understood is never shown as a finished comparison.
 * A server from before these states says only `checked`: true is "compared", else "not_compared".
 */
export function checkState(result) {
  const state = result?.check_state;
  const reason = typeof result?.check_reason === "string" ? result.check_reason : null;
  if (state === undefined || state === null) {
    return result?.checked === true ? { state: "compared", reason: null } : { state: "not_compared", reason: null };
  }
  if (state === "compared") {
    // `checked` is true exactly when the comparison ran to its end; one that says otherwise did not
    return result.checked === false ? { state: "incomplete", reason: null } : { state: "compared", reason: null };
  }
  if (state === "not_compared") return { state, reason };
  return { state: "incomplete", reason };
}

/** The entries of a list that can be shown: an object with a value in words. */
const shown = (items) => (Array.isArray(items) ? items : []).filter((u) => u && typeof u.value === "string" && u.value);

/** The details the server named for one part of the explanation (`index` for a place in a list). */
export function marksFor(items, part, index = null) {
  return (Array.isArray(items) ? items : []).filter(
    (u) => u && u.part === part && (index === null ? u.index === null || u.index === undefined : u.index === index)
  );
}

/** Does the page show this part of the explanation, so that a mark for it has a place? */
function hasPlace(mark, result) {
  if (mark.part === "title" || mark.part === "summary") return mark.index === null || mark.index === undefined;
  const lists = { action: result?.actions, key_fact: result?.key_facts, hard_word: result?.hard_words };
  const list = lists[mark.part];
  return Array.isArray(list) && Number.isInteger(mark.index) && mark.index >= 0 && mark.index < list.length;
}

/**
 * The details the server named for a part the page does not show (a place past the end of a
 * list, a part the page does not know). They are counted, so they are shown too, under the note
 * for the whole explanation (R65-W2): nothing that is counted is left out.
 */
export function marksWithoutPlace(items, result) {
  return shown(items).filter((u) => !hasPlace(u, result));
}

/** The sentence beside a part with details that are not in the document. Empty when none. */
export function markSentence(items, source) {
  const list = shown(items);
  if (list.length === 0) return "";
  const named = list.map((u) => `\u201c${u.value}\u201d (${kindWord(u.kind)})`);
  if (list.length === 1) return `Check the original. ${named[0]} is not in ${sourceWords(source)}.`;
  return `Check the original. These are not in ${sourceWords(source)}: ${named.join(", ")}.`;
}

/** The sentence beside a part with details that were recognised and not compared. Empty when none. */
export function notCheckedSentence(items) {
  const list = shown(items);
  if (list.length === 0) return "";
  const named = list.map((u) => `\u201c${u.value}\u201d (${kindWord(u.kind)}; ${reasonWords(u.reason)})`);
  return `Not checked: ${named.join(", ")}. Look for ${list.length === 1 ? "it" : "them"} in the original.`;
}

const YOURSELF = "Compare each date, time, amount of money and number with the original yourself.";
const count = (n) => (n === 1 ? "1 detail" : `${n} details`);

/**
 * What the page says about the whole explanation:
 * { state, level, lines, unplaced: { unsupported, notChecked } }.
 *
 * level: "marked"      compared, and some details are not in the document;
 *        "unsure"      compared, none of those, and some details could not be compared;
 *        "compared"    compared, and neither;
 *        "incomplete"  the comparison could not be completed;
 *        "none"        nothing was compared.
 */
export function checkSummary(result, { source, compared, provider } = {}) {
  const where = sourceWords(source);
  const { state, reason } = checkState(result);
  const nothing = { unsupported: [], notChecked: [] };
  if (state === "not_compared") {
    return { state, level: "none", lines: ["This explanation was not compared with your document.", YOURSELF], unplaced: nothing };
  }
  if (state === "incomplete") {
    const why = STATE_REASON_WORDS[reason];
    return {
      state,
      level: "incomplete",
      lines: [
        why ? `The check could not be completed: ${why}.` : "The check could not be completed.",
        `Nothing in this explanation was compared with your document. ${YOURSELF}`,
      ],
      unplaced: nothing,
    };
  }
  const kinds = comparedKinds(compared);
  const missing = shown(result.unsupported);
  const unsure = shown(result.not_checked);
  const lines = [];
  if (missing.length) {
    lines.push(
      `${count(missing.length)} in this explanation ${missing.length === 1 ? "is" : "are"} not in ${where}. ${missing.length === 1 ? "It is" : "They are"} marked \u201cCheck the original\u201d.`
    );
  }
  if (unsure.length) {
    lines.push(
      `${count(unsure.length)} in this explanation could not be compared. ${unsure.length === 1 ? "It is" : "They are"} marked \u201cNot checked\u201d.`
    );
  }
  // Said as what the comparison found, not as what is true of the explanation: it may hold no
  // such detail at all, and one written in a way the comparison does not recognise is not seen.
  lines.push(`The check found no ${missing.length || unsure.length ? "other " : ""}${kinds} in this explanation that is missing from ${where}.`);
  lines.push(
    "Only those details were compared. Days of the week, words like \u201ctomorrow\u201d, time zones, percentages, lengths of time and doses are not compared. The check does not look at names, addresses, numbers written as words, short numbers or what the words mean. It does not show that the explanation is right, or that nothing is missing."
  );
  if (source === "photo" || source === "pages") {
    lines.push(
      `That text was read from your ${source === "photo" ? "photo" : "pages"} by ${provider || "the language service"}. The reading can be wrong too: compare it with the page.`
    );
  }
  return {
    state,
    level: missing.length ? "marked" : unsure.length ? "unsure" : "compared",
    lines,
    unplaced: { unsupported: marksWithoutPlace(result.unsupported, result), notChecked: marksWithoutPlace(result.not_checked, result) },
  };
}

/**
 * What the page says under one answer: [{ level, text }], in the order shown.
 * level "marked" | "unsure" | "incomplete" | "none". Empty when the answer was compared and
 * nothing was named.
 */
export function answerNotes(answer, source) {
  const { state, reason } = checkState(answer);
  if (state === "not_compared") return [{ level: "none", text: "This answer was not compared with the document." }];
  if (state === "incomplete") {
    const why = STATE_REASON_WORDS[reason];
    return [
      {
        level: "incomplete",
        text: `The check of this answer could not be completed${why ? `: ${why}` : ""}. Nothing in it was compared with the document.`,
      },
    ];
  }
  return [
    { level: "marked", text: markSentence(answer.unsupported, source) },
    { level: "unsure", text: notCheckedSentence(answer.not_checked) },
  ].filter((note) => note.text);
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

/** The explanation as plain text to save, with each mark and what the comparison did and did not do. */
export function understoodToText(result, answers = [], { source, compared, provider } = {}) {
  const summary = checkSummary(result, { source, compared, provider });
  const marked = summary.state === "compared";
  const mark = (part, index = null) => {
    if (!marked) return [];
    return [markSentence(marksFor(result.unsupported, part, index), source), notCheckedSentence(marksFor(result.not_checked, part, index))]
      .filter(Boolean)
      .map((sentence) => `  [${sentence}]`);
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
    answerNotes(qa, source).forEach((note) => lines.push(`  [${note.text}]`));
    lines.push("");
  });
  lines.push(...summary.lines);
  const elsewhere = [markSentence(summary.unplaced.unsupported, source), notCheckedSentence(summary.unplaced.notChecked)].filter(Boolean);
  if (elsewhere.length) lines.push("In a part of the explanation that is not shown on its own:", ...elsewhere.map((s) => `  [${s}]`));
  lines.push("", "Explained by TalkMotion. Check anything important with the sender.");
  return lines.join("\n");
}
