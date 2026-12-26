import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Alert, Button, Input, Skeleton, Spin } from "antd";
import {
  DeleteOutlined,
  DownloadOutlined,
  FileAddOutlined,
  FileTextOutlined,
  InfoCircleOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { askAboutDocument, explainPhoto, explainText, getExplainInfo, readPage } from "./api";
import shrinkImage from "./shrinkImage";
import { PDF_PAGES, isPdf, pdfOpensHere, pdfToPages } from "./pdfPages";
import {
  answerNotes,
  checkState,
  checkSummary,
  markSentence,
  marksFor,
  notCheckedSentence,
  pagesText,
  sentLength,
  understoodToText,
  unreadableNotes,
} from "./understand";
import { TappableText } from "../conversation/components/CaptionStream";
import "../conversation/conversation.css";
import "./explain.css";
import "./understand.css";

/**
 * Beside the part of the explanation it is about, an icon and words, one line for each kind of
 * finding so the two are never read as one:
 *   "Check the original": a detail that is not in the document;
 *   "Not checked": a detail that was recognised and could not be compared.
 */
function Marks({ missing, unsure, source }) {
  const notIn = markSentence(missing, source);
  const notCompared = notCheckedSentence(unsure);
  if (!notIn && !notCompared) return null;
  return (
    <>
      {notIn && (
        <p className="ud-mark" role="note">
          <WarningOutlined aria-hidden /> {notIn}
        </p>
      )}
      {notCompared && (
        <p className="ud-mark ud-mark--unsure" role="note">
          <QuestionCircleOutlined aria-hidden /> {notCompared}
        </p>
      )}
    </>
  );
}

/** One line under an answer, by what it says: a finding, an unfinished check, or no check. */
function AnswerNote({ level, text }) {
  const Icon = level === "marked" || level === "incomplete" ? WarningOutlined : level === "unsure" ? QuestionCircleOutlined : InfoCircleOutlined;
  return (
    <p className={`ud-mark ud-mark--${level}`} role="note">
      <Icon aria-hidden /> {text}
    </p>
  );
}

/**
 * What the comparison did, for the whole explanation. No tick is ever shown here: a comparison
 * that names nothing is not a sign that the explanation is right (REVIEW-R65, R65-W1).
 */
function CheckNote({ result, source, compared, provider }) {
  const { level, lines, unplaced } = checkSummary(result, { source, compared, provider });
  const Icon = level === "marked" || level === "incomplete" ? WarningOutlined : level === "unsure" ? QuestionCircleOutlined : InfoCircleOutlined;
  const elsewhere = unplaced.unsupported.length > 0 || unplaced.notChecked.length > 0;
  return (
    <div className={`ud-check ud-check--${level}`} role="note" aria-label="What was compared with your document">
      <p className="ud-check__first">
        <Icon aria-hidden /> {lines[0]}
      </p>
      {lines.slice(1).map((line) => (
        <p key={line}>{line}</p>
      ))}
      {elsewhere && (
        // Counted above, and about a part this page does not show on its own: shown here, so
        // that nothing that is counted is left out (R65-W2).
        <div className="ud-check__elsewhere">
          <p>In a part of the explanation that is not shown on its own:</p>
          <Marks missing={unplaced.unsupported} unsure={unplaced.notChecked} source={source} />
        </div>
      )}
    </div>
  );
}

function Original({ source, pages, text, provider, headingId }) {
  const { t } = useTranslation();
  const read = source === "photo" || source === "pages";
  return (
    <section className="ud-original" aria-labelledby={headingId}>
      <h2 id={headingId}>{t("understand.original", "Your document")}</h2>
      {pages.map((page, i) => (
        <figure key={page.id} className="ud-figure">
          <img src={page.url} alt={`Page ${i + 1} of ${pages.length} of your document`} />
          <figcaption>{`Page ${i + 1} of ${pages.length}`}</figcaption>
        </figure>
      ))}
      <h3>{read ? `The text read from your ${source === "photo" ? "photo" : "pages"}` : t("understand.pasted", "The text you pasted")}</h3>
      {read && (
        <p className="ud-hint">
          {`Read by ${provider}. The reading can be wrong: compare it with the page.`}
        </p>
      )}
      {text ? (
        // A long text scrolls inside its box: the box takes focus so the keyboard can scroll it.
        <pre className="ud-text" tabIndex={0} aria-label={read ? "The text that was read" : "The text you pasted"}>
          {text}
        </pre>
      ) : (
        <p className="ud-hint">{t("understand.noText", "No text could be read.")}</p>
      )}
    </section>
  );
}

function Understood({ result, source, pages, info, onReset }) {
  const { t } = useTranslation();
  const ids = useId();
  const [show, setShow] = useState("explained"); // which one a narrow screen shows
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState([]);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState(null);
  const heading = useRef(null);
  // The kinds that are compared, as the server names them (`check.compared`; `checks` from a
  // server before REVIEW-R65).
  const about = { source, compared: info.check?.compared || info.checks, provider: info.provider };
  // Details are marked beside their parts only when the comparison ran to its end.
  const compared = checkState(result).state === "compared";

  // The explanation has arrived: a screen reader starts at its heading.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const ask = async () => {
    const q = question.trim();
    if (!q || !result.text || asking) return;
    setAsking(true);
    setAskError(null);
    try {
      const res = await askAboutDocument(result.text, q);
      setAnswers((list) => [
        ...list,
        {
          question: q,
          answer: res.answer,
          // what the server said about its comparison, as it said it (understand.js reads it)
          checked: res.checked,
          check_state: res.check_state,
          check_reason: res.check_reason,
          unsupported: res.unsupported || [],
          not_checked: res.not_checked || [],
        },
      ]);
      setQuestion("");
    } catch (err) {
      setAskError(err.message);
    } finally {
      setAsking(false);
    }
  };

  const save = () => {
    const blob = new Blob([understoodToText(result, answers, about)], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `explained-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const marks = (part, index = null) =>
    compared ? (
      <Marks missing={marksFor(result.unsupported, part, index)} unsure={marksFor(result.not_checked, part, index)} source={source} />
    ) : null;

  return (
    <div className="ud-result" data-show={show}>
      <div className="ud-switch" role="group" aria-label={t("understand.switch", "What to show")}>
        <button type="button" aria-pressed={show === "explained"} onClick={() => setShow("explained")}>
          {t("understand.showExplained", "Explanation")}
        </button>
        <button type="button" aria-pressed={show === "original"} onClick={() => setShow("original")}>
          {t("understand.showOriginal", "Your document")}
        </button>
      </div>

      <section className="ud-explained" aria-labelledby={`${ids}-title`}>
        <h2 id={`${ids}-title`} ref={heading} tabIndex={-1}>
          {result.title || t("explain.resultTitle", "What it says")}
        </h2>
        {marks("title")}
        {result.important && (
          <p className="ud-important" role="note">
            <WarningOutlined aria-hidden />{" "}
            <strong>{t("explain.important", "Important")}.</strong>{" "}
            {t(
              "explain.importantNote",
              "This looks important (a deadline, money, or a health or legal matter). Check it with the sender, or ask for a qualified interpreter."
            )}
          </p>
        )}
        <CheckNote result={result} {...about} />
        {result.unreadable && (
          <p className="ud-unreadable" role="note">
            <InfoCircleOutlined aria-hidden /> <strong>{t("explain.unreadable", "Some parts could not be read")}.</strong> {result.unreadable}
          </p>
        )}

        <div className="ex-summary">
          <TappableText text={result.summary} />
        </div>
        {marks("summary")}
        <p className="ud-hint">{t("explain.tapHint", "Tap a word to see its sign, where we have one.")}</p>

        {result.actions?.length > 0 && (
          <>
            <h3>{t("explain.todo", "What to do")}</h3>
            <ul className="ud-list">
              {result.actions.map((a, i) => (
                <li key={`${i}-${a.what}`}>
                  <span className="ex-action">{a.what}</span>
                  {a.when && <span className="ud-when">{a.when}</span>}
                  {marks("action", i)}
                </li>
              ))}
            </ul>
          </>
        )}

        {result.key_facts?.length > 0 && (
          <>
            <h3>{t("explain.facts", "Key facts")}</h3>
            <ul className="ud-list">
              {result.key_facts.map((f, i) => (
                <li key={`${i}-${f}`}>
                  {f}
                  {marks("key_fact", i)}
                </li>
              ))}
            </ul>
          </>
        )}

        {result.hard_words?.length > 0 && (
          <>
            <h3>{t("explain.words", "Words")}</h3>
            <ul className="ud-list">
              {result.hard_words.map((w, i) => (
                <li key={`${i}-${w.word}`}>
                  <strong>
                    <TappableText text={w.word} />
                  </strong>
                  : {w.meaning}
                  {marks("hard_word", i)}
                </li>
              ))}
            </ul>
          </>
        )}

        <h3>{t("explain.askTitle", "Ask about it")}</h3>
        {result.text ? (
          <>
            {answers.map((qa, i) => (
              <div key={`${i}-${qa.question}`} className="ex-qa">
                <p className="ud-question">{qa.question}</p>
                <div className="ex-answer">
                  <TappableText text={qa.answer} />
                </div>
                {answerNotes(qa, source).map((note) => (
                  <AnswerNote key={note.level} level={note.level} text={note.text} />
                ))}
              </div>
            ))}
            {askError && <Alert type="warning" showIcon className="ex-gap" message={askError} />}
            <div className="ud-ask">
              <label htmlFor={`${ids}-q`}>{t("explain.askLabel", "Your question")}</label>
              <div className="ex-row">
                <Input
                  id={`${ids}-q`}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onPressEnter={ask}
                  maxLength={500}
                  aria-describedby={`${ids}-qhelp`}
                />
                <Button type="primary" onClick={ask} loading={asking} disabled={!question.trim()}>
                  {t("explain.ask", "Ask")}
                </Button>
              </div>
              <p className="ud-hint" id={`${ids}-qhelp`}>
                {`For example: How much do I have to pay? Your question and the document's text are sent to ${info.provider}.`}
              </p>
            </div>
          </>
        ) : (
          <p className="ud-hint">{t("understand.noQuestions", "No text could be read, so questions about it cannot be answered.")}</p>
        )}

        <div className="ud-buttons">
          <Button icon={<DownloadOutlined aria-hidden />} onClick={save}>
            {t("understand.save", "Save the explanation")}
          </Button>
          <Button icon={<ReloadOutlined aria-hidden />} onClick={onReset}>
            {t("understand.another", "Another document")}
          </Button>
        </div>
      </section>

      <Original source={source} pages={pages} text={result.text} provider={info.provider} headingId={`${ids}-original`} />
    </div>
  );
}

const pageCount = (n) => `${n} ${n === 1 ? "page" : "pages"}`;

/**
 * /explain with the flag document_check (Deaf-first WP14): "Understand a document".
 *
 * Nothing leaves the device when a photo or a PDF is chosen. The page first says who the
 * document is sent to, by the name the server gives; when the server cannot be asked, nothing
 * can be sent. One photo is explained as it is; several pages are read one by one and explained
 * as one text. The explanation is shown beside the original. The server compares the dates,
 * times, amounts of money and long numbers it recognises in the explanation with the document's
 * text; the page marks the ones it reports as not there, marks apart the ones it could not
 * compare, and says so when the comparison did not finish (understand.js). That comparison is
 * of those details only: the page never says the explanation, or its meaning, was verified.
 */
export default function UnderstandPage() {
  const { t } = useTranslation();
  const ids = useId();
  const [info, setInfo] = useState(null);
  const [infoError, setInfoError] = useState(null);
  const [pages, setPages] = useState([]); // [{ id, file, url }], on this device only
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(null); // null | "Getting the pages ready" | "Reading page 2 of 3" ...
  const [error, setError] = useState(null);
  const [said, setSaid] = useState(""); // what just happened to the pages, for everyone and a screen reader
  const [at, setAt] = useState("pages"); // the part of the page that was used last: its line says what is going on
  const [result, setResult] = useState(null); // { explanation, source, pages }
  const fileRef = useRef(null);
  const nextId = useRef(1);
  const readings = useRef(new Map()); // page id -> what the server read on it, for a second try


  const load = useCallback(() => {
    setInfoError(null);
    getExplainInfo()
      .then(setInfo)
      .catch((err) => setInfoError(err.message));
  }, []);
  useEffect(load, [load]);

  // The pictures of the pages are held by the browser until the page is left.
  const made = useRef(new Set());
  useEffect(() => {
    const urls = made.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const title = (
    <h1 className="ud-h1">
      <FileTextOutlined aria-hidden /> {t("understand.title", "Understand a document")}
    </h1>
  );

  if (infoError && !info) {
    return (
      <div className="ud-root">
        {title}
        <Alert
          type="error"
          showIcon
          message={t("understand.loadFailed", "This page could not be loaded, so nothing can be sent.")}
          description={infoError}
          action={<Button onClick={load}>{t("history.tryAgain", "Try again")}</Button>}
        />
      </div>
    );
  }
  if (!info) {
    return (
      <div className="ud-root">
        {title}
        <Skeleton active />
      </div>
    );
  }
  if (!info.available) {
    return (
      <div className="ud-root">
        {title}
        <Alert type="info" showIcon message={t("understand.unavailable", "Documents cannot be explained right now: no language service is set up.")} />
      </div>
    );
  }

  const room = Math.max(0, info.max_pages - pages.length);
  const working = Boolean(busy);
  // An older browser cannot run the part that opens PDFs: it is offered photos only, and told.
  const pdfs = PDF_PAGES && pdfOpensHere();

  const addFiles = async (event) => {
    const chosen = [...(event.target.files || [])];
    event.target.value = ""; // the same file can be chosen again
    if (!chosen.length || working) return;
    setAt("pages");
    setError(null);
    setSaid("");
    setBusy(t("understand.preparing", "Getting the pages ready. Nothing is sent."));
    const added = [];
    const notes = [];
    let left = room;
    try {
      for (const file of chosen) {
        if (isPdf(file) && pdfs) {
          if (left <= 0) {
            notes.push(`\u201c${file.name}\u201d was not added: ${pageCount(info.max_pages)} at most.`);
            continue;
          }
          // eslint-disable-next-line no-await-in-loop
          const drawn = await pdfToPages(file, { maxPages: left });
          added.push(...drawn.pages);
          left -= drawn.pages.length;
          if (drawn.total > drawn.pages.length) {
            notes.push(`\u201c${file.name}\u201d has ${pageCount(drawn.total)}: only the first ${drawn.pages.length} ${drawn.pages.length === 1 ? "was" : "were"} added.`);
          }
        } else if ((file.type || "").startsWith("image/")) {
          if (left <= 0) {
            notes.push(`\u201c${file.name}\u201d was not added: ${pageCount(info.max_pages)} at most.`);
            continue;
          }
          // eslint-disable-next-line no-await-in-loop
          added.push(await shrinkImage(file));
          left -= 1;
        } else {
          notes.push(
            isPdf(file) && PDF_PAGES
              ? `\u201c${file.name}\u201d was not added: PDFs cannot be opened in this browser. Take photos of the pages instead.`
              : `\u201c${file.name}\u201d was not added: it is not a photo${pdfs ? " or a PDF" : ""}.`
          );
        }
      }
    } catch (err) {
      setError(err.message);
    }
    const fresh = added.map((file) => {
      const url = URL.createObjectURL(file);
      made.current.add(url);
      const id = nextId.current;
      nextId.current += 1;
      return { id, file, url };
    });
    const total = pages.length + fresh.length;
    setPages((list) => [...list, ...fresh]);
    setSaid([fresh.length ? `${pageCount(fresh.length)} added. ${pageCount(total)} ready; nothing has been sent.` : "", ...notes].filter(Boolean).join(" "));
    setBusy(null);
  };

  const removePage = (id) => {
    const page = pages.find((p) => p.id === id);
    if (!page || working) return;
    URL.revokeObjectURL(page.url);
    made.current.delete(page.url);
    readings.current.delete(id);
    const left = pages.length - 1;
    setAt("pages");
    setError(null);
    setPages((list) => list.filter((p) => p.id !== id));
    setSaid(left ? `Page removed. ${pageCount(left)} ready; nothing has been sent.` : "Page removed. No pages are chosen.");
  };

  const run = async (where, work) => {
    if (working) return;
    setAt(where);
    setError(null);
    setSaid("");
    try {
      setResult(await work());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  const sendPages = () =>
    run("pages", async () => {
      if (pages.length === 1) {
        setBusy(t("explain.working", "Reading it. This can take up to half a minute."));
        return { explanation: await explainPhoto(pages[0].file), source: "photo", pages };
      }
      const read = [];
      for (const [i, page] of pages.entries()) {
        let reading = readings.current.get(page.id);
        if (!reading) {
          setBusy(`Reading page ${i + 1} of ${pages.length}. Each page can take up to half a minute.`);
          try {
            // eslint-disable-next-line no-await-in-loop
            reading = await readPage(page.file);
          } catch (err) {
            throw new Error(`Page ${i + 1} could not be read. ${err.message} Nothing was explained.`);
          }
          readings.current.set(page.id, reading);
        }
        read.push(reading);
      }
      const joined = pagesText(read);
      if (sentLength(joined) > info.max_chars) {
        throw new Error(
          `These pages hold more text than can be explained at once (${sentLength(joined).toLocaleString("en-US")} characters; ${info.max_chars.toLocaleString("en-US")} at most). Remove a page and try again.`
        );
      }
      setBusy(t("understand.explaining", "Explaining the pages. This can take up to half a minute."));
      const explanation = await explainText(joined);
      // Explained from the text of the pages: what could not be read is known from the reading.
      return { explanation: { ...explanation, unreadable: unreadableNotes(read) || explanation.unreadable }, source: "pages", pages };
    });

  const sendText = () =>
    run("text", async () => {
      const pasted = text.trim();
      if (sentLength(pasted) > info.max_chars) {
        throw new Error(
          `This text is longer than can be explained at once (${sentLength(pasted).toLocaleString("en-US")} characters with its line breaks; ${info.max_chars.toLocaleString("en-US")} at most). Take a part out and try again.`
        );
      }
      setBusy(t("explain.working", "Reading it. This can take up to half a minute."));
      return { explanation: await explainText(pasted), source: "text", pages: [] };
    });

  const reset = () => {
    pages.forEach((p) => {
      URL.revokeObjectURL(p.url);
      made.current.delete(p.url);
    });
    readings.current.clear();
    setPages([]);
    setText("");
    setResult(null);
    setError(null);
    setSaid("");
  };

  if (result) {
    return (
      <div className="ud-root ud-root--result">
        {title}
        <Understood result={result.explanation} source={result.source} pages={result.pages} info={info} onReset={reset} />
      </div>
    );
  }

  const noticeId = `${ids}-notice`;
  // What is going on, and what went wrong, is said in the part of the page that was used, just
  // above the button that was pressed: on the screen whenever that button is, also on a phone
  // where the bar at the bottom covers what is under it. Both lines are always there, so a screen
  // reader hears the one that fills; only one is ever filled.
  const status = (where) => (
    <div className="ud-said">
      <div className="ud-status" role="status" data-part={where}>
        {at !== where ? null : busy ? (
          <>
            <Spin size="small" /> {busy}
          </>
        ) : (
          said
        )}
      </div>
      {error && at === where && <Alert type="error" showIcon className="ud-error" message={error} />}
    </div>
  );
  return (
    <div className="ud-root">
      {title}
      <p className="ud-intro">
        {t(
          "understand.intro",
          "Choose photos of a letter, bill, form, notice or medicine label, or paste its text. You get it back in plain English: what it says, what to do and by when, and the hard words explained."
        )}
      </p>

      <section className="ud-notice" id={noticeId} aria-labelledby={`${ids}-nh`}>
        <h2 id={`${ids}-nh`}>{t("understand.before", "Before you send anything")}</h2>
        <ul>
          <li>
            {info.outside
              ? `When you press \u201cExplain\u201d, the pages or the text you chose are sent to ${info.provider}, an outside company, which reads and explains them.`
              : `When you press \u201cExplain\u201d, the pages or the text you chose are sent to ${info.provider}. This is a test set-up: nothing goes to an outside company.`}
          </li>
          <li>{t("understand.untilThen", "Until you press it, nothing you choose here leaves this device.")}</li>
          <li>{t("understand.notKept", "TalkMotion does not keep the pages, the text or the explanation.")}</li>
          <li>
            {t(
              "understand.canBeWrong",
              "The explanation can be wrong. For health, legal or money matters, check with the sender or ask for a qualified interpreter."
            )}
          </li>
        </ul>
      </section>

      <section className="ud-section" aria-labelledby={`${ids}-ph`}>
        <h2 id={`${ids}-ph`}>{pdfs ? t("understand.pagesPdf", "Photos or a PDF") : t("understand.pagesOnly", "Photos")}</h2>
        <p className="ud-hint">
          {`Up to ${pageCount(info.max_pages)}. One page in each photo, flat, in good light, with all the edges in the picture.`}
        </p>
        {PDF_PAGES && !pdfs && (
          <p className="ud-hint" data-testid="ud-no-pdf">
            {t("understand.noPdfHere", "PDFs cannot be opened in this browser: it is too old for that. Take a photo of each page instead.")}
          </p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept={pdfs ? "image/*,application/pdf" : "image/*"}
          multiple
          hidden
          onChange={addFiles}
          data-testid="ud-files"
        />
        {pages.length > 0 && (
          <ol className="ud-pages" aria-label={t("understand.chosen", "Pages chosen")}>
            {pages.map((page, i) => (
              <li key={page.id}>
                <img src={page.url} alt={`Page ${i + 1}, small picture`} />
                <span className="ud-pages__name">{`Page ${i + 1}`}</span>
                <Button icon={<DeleteOutlined aria-hidden />} onClick={() => removePage(page.id)} disabled={working} aria-label={`Remove page ${i + 1}`}>
                  {t("understand.remove", "Remove")}
                </Button>
              </li>
            ))}
          </ol>
        )}
        {status("pages")}
        <div className="ud-buttons">
          <Button icon={<FileAddOutlined aria-hidden />} onClick={() => fileRef.current?.click()} disabled={working || room === 0}>
            {pages.length ? t("understand.addMore", "Add another page") : pdfs ? t("understand.addPdf", "Choose photos or a PDF") : t("understand.add", "Choose photos")}
          </Button>
          <Button type="primary" onClick={sendPages} disabled={working || pages.length === 0} aria-describedby={noticeId}>
            {pages.length > 1 ? `Explain these ${pages.length} pages` : t("understand.explainPage", "Explain this page")}
          </Button>
        </div>
        {room === 0 && <p className="ud-hint">{`${pageCount(info.max_pages)} at most. Remove one to add another.`}</p>}
      </section>

      <section className="ud-section" aria-labelledby={`${ids}-th`}>
        <h2 id={`${ids}-th`}>{t("understand.orPaste", "Or paste the text")}</h2>
        <label htmlFor={`${ids}-text`} className="ud-label">
          {t("explain.pasteLabel", "Text of the document")}
        </label>
        <Input.TextArea
          id={`${ids}-text`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoSize={{ minRows: 4, maxRows: 12 }}
          maxLength={info.max_chars}
          disabled={working}
        />
        {status("text")}
        <div className="ud-buttons">
          <Button type="primary" onClick={sendText} disabled={working || !text.trim()} aria-describedby={noticeId}>
            {t("understand.explainText", "Explain this text")}
          </Button>
        </div>
      </section>
    </div>
  );
}
