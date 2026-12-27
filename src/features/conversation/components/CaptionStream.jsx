import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Input, Space } from "antd";
import { AudioOutlined, DownOutlined, EditOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import SignWord from "./SignWord";
import { normaliseWord } from "../dictionaryApi";
import { isUnidentifiedSpeech } from "../group";
import { PersonNumber } from "./GroupBar";
import { isUncertain, uncertainReasons, uncertainWhy } from "../../audio/acceptance";
import "../../audio/audio.css";

/** Splits a final caption into words; each word with letters becomes a button. */
export function TappableText({ text }) {
  return String(text)
    .split(/(\s+)/)
    .map((part, i) => {
      const word = normaliseWord(part);
      return word ? <SignWord key={i} raw={part} word={word} /> : part;
    });
}

/**
 * Lines from this device that the other person produced. Same rule as the API's
 * speaker_label: speech heard by a Deaf or non-speaking person's device, and text typed on a
 * hearing owner's shared phone.
 */
export function fromOtherPerson(device, spoken) {
  if (!device) return false;
  if (device.role === "primary" && spoken) return true;
  return device.role === "partner" && !spoken && device.isOwner && device.mode === "same_device";
}

function speakerName(participants, pid, meId, t, device, spoken, group = null) {
  // In a group (WP11), speech heard by the phone of a person who reads captions was said by
  // someone near that phone: nobody can be named for it, and it never gets the owner's name.
  if (group && isUnidentifiedSpeech(pid === meId ? device : participants[pid], spoken)) {
    const nobody = t("group.unidentified", "Speaker not identified");
    if (pid === meId) return nobody;
    const owner = participants[pid]?.displayName;
    return owner ? `${nobody} (${t("group.heardNear", "heard near")} ${owner})` : nobody;
  }
  if (pid === meId) {
    if (fromOtherPerson(device, spoken)) {
      return device.partnerLabel || t("conversation.otherPerson", "Other person");
    }
    return t("conversation.you", "You");
  }
  return participants[pid]?.displayName || t("conversation.someone", "Someone");
}

/**
 * Speech the API marked unclear (AUD-4): the words heard stay visible, marked "Speech unclear",
 * and nothing is signed or answered automatically. The person reading can sign it anyway,
 * correct it first (the heard words stay shown), ask the speaker to say it again, or dismiss it.
 *
 * Only the newest unclear line shows its buttons; older ones are one line with "Review", so a
 * run of coughs or "hmm"s never pushes the conversation off the screen. What was heard, what the
 * reader corrected it to and what is signed are labelled apart. A correction is never sent to the
 * other person or saved in the conversation; to sign one, its words go to the sign service
 * (englishToGloss, which asks OpenAI for sign order), and the reader is told so before saving (R-CORR).
 * In a private conversation (review.privateSign, PRIV-1) the avatar signs the words one by one from
 * TalkMotion's own signs and OpenAI is never asked, so the notice says that instead.
 */
function UncertainNote({ u, theirs, review, latest }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(u.text);
  const inputRef = useRef(null);
  const correctRef = useRef(null);
  const returnFocusRef = useRef(false);
  // Focus goes into the box when correcting starts, and back to its button when it ends.
  useEffect(() => {
    if (editing) inputRef.current?.focus();
    else if (returnFocusRef.current) {
      returnFocusRef.current = false;
      correctRef.current?.focus();
    }
  }, [editing]);
  const stopEditing = () => {
    returnFocusRef.current = true;
    setEditing(false);
  };
  const decision = review.decisions?.[u.id];
  const why = uncertainWhy(uncertainReasons(u), t);
  const undoRef = useRef(null);
  const reviewRef = useRef(null);
  const focusNextRef = useRef(null);
  useEffect(() => {
    const target = focusNextRef.current;
    focusNextRef.current = null;
    if (target === "undo") undoRef.current?.focus();
    else if (target === "correct") correctRef.current?.focus();
  });
  const save = (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    review.onCorrect(u, text);
    stopEditing();
  };
  if (decision?.how === "dismissed") {
    return (
      <div className="conv-unclear conv-unclear--short">
        <p className="conv-unclear__label">
          <QuestionCircleOutlined aria-hidden /> {t("audio.dismissed", "Unclear speech dismissed. Not signed.")}{" "}
          <Button
            type="link"
            size="small"
            ref={undoRef}
            onClick={() => {
              focusNextRef.current = "correct";
              setExpanded(true);
              review.onUndo(u);
            }}
          >
            {t("audio.undo", "Undo")}
          </Button>
        </p>
      </div>
    );
  }
  const open = theirs && (latest || expanded || editing);
  return (
    <div className={`conv-unclear${open ? "" : " conv-unclear--short"}`}>
      <p className="conv-unclear__label">
        <QuestionCircleOutlined aria-hidden /> <strong>{t("audio.unclear", "Speech unclear")}.</strong>{" "}
        {!decision && t("audio.notSigned", "Not signed or answered automatically.")}{" "}
        {open && <span className="conv-unclear__why">{why}</span>}
        {theirs && !open && (
          <Button type="link" size="small" ref={reviewRef} onClick={() => setExpanded(true)}>
            {t("audio.review", "Review")}
          </Button>
        )}
      </p>
      {decision?.how === "confirmed" && (
        <p className="conv-unclear__decision">{t("audio.youSigned", "You chose to sign the words as heard.")}</p>
      )}
      {decision?.how === "corrected" && (
        <p className="conv-unclear__decision">
          <span className="tm-heard-tag">{t("audio.yourCorrection", "Your correction")}</span> “{decision.text}”{" "}
          <span className="conv-unclear__where">
            {!review.canSign
              ? t("audio.correctionKept", "Kept on this device only.")
              : review.privateSign
                ? t(
                    "audio.correctionSentPrivate",
                    "Signed instead of the words heard, one word at a time in English word order (not sign language grammar), from TalkMotion's own signs. Not sent to an outside AI service, to the other person, or saved in the conversation."
                  )
                : t(
                    "audio.correctionSent",
                    "Signed instead of the words heard. Sent to TalkMotion's sign service and OpenAI to put it in sign order. Not sent to the other person or saved in the conversation."
                  )}
          </span>
        </p>
      )}
      {open && editing && (
        <form className="conv-unclear__edit" onSubmit={save}>
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label={t("audio.correctLabel", "What was said")}
            aria-describedby={`conv-correction-note-${u.id}`}
            maxLength={1000}
            ref={inputRef}
          />
          <Button htmlType="submit" type="primary" size="small">
            {review.canSign ? t("audio.saveAndSign", "Save and sign") : t("audio.save", "Save")}
          </Button>
          <Button size="small" onClick={stopEditing}>
            {t("audio.cancel", "Cancel")}
          </Button>
          <p className="conv-unclear__where" id={`conv-correction-note-${u.id}`}>
            {!review.canSign
              ? t("audio.correctionKept", "Kept on this device only.")
              : review.privateSign
                ? t(
                    "audio.correctionWillSendPrivate",
                    "Save and sign: the avatar signs your words one word at a time in English word order (not sign language grammar), from TalkMotion's own signs. They are not sent to an outside AI service or to the other person."
                  )
                : t(
                    "audio.correctionWillSend",
                    "Save and sign sends your words to TalkMotion's sign service and OpenAI to put them in sign order. They are not sent to the other person."
                  )}
          </p>
        </form>
      )}
      {open && !editing && (
        <Space wrap size="small" className="conv-unclear__actions">
          {review.canSign && !decision && (
            <Button size="small" onClick={() => review.onSign(u)}>
              {t("audio.signIt", "Sign it")}
            </Button>
          )}
          <Button size="small" ref={correctRef} onClick={() => setEditing(true)}>
            {t("audio.correct", "Correct the words")}
          </Button>
          {review.canReply && (
            <Button size="small" onClick={() => review.onAskRepeat(u)}>
              {t("audio.askRepeat", "Ask them to repeat")}
            </Button>
          )}
          {!decision && review.onDismiss && (
            <Button
              size="small"
              onClick={() => {
                focusNextRef.current = "undo";
                setExpanded(false);
                review.onDismiss(u);
              }}
            >
              {t("audio.dismiss", "Dismiss")}
            </Button>
          )}
        </Space>
      )}
    </div>
  );
}

/**
 * The part of the caption box a person can see: the box, less what an on-screen keyboard covers
 * (window.visualViewport is the part of the page on the screen). hiddenBelow is how much of the
 * box's bottom is under the keyboard, hiddenAbove how much of its top is off the screen.
 */
function shownPart(box) {
  const r = box.getBoundingClientRect();
  let top = r.top;
  let bottom = r.bottom;
  const viewport = typeof window !== "undefined" ? window.visualViewport : null;
  if (viewport && viewport.height > 0) {
    top = Math.max(top, viewport.offsetTop);
    bottom = Math.min(bottom, viewport.offsetTop + viewport.height);
  }
  if (!(bottom > top)) return { top: r.top, bottom: r.bottom, hiddenAbove: 0, hiddenBelow: 0, cut: false };
  return { top, bottom, hiddenAbove: Math.max(0, top - r.top), hiddenBelow: Math.max(0, r.bottom - bottom), cut: top > r.top + 1 || bottom < r.bottom - 1 };
}

/** Where the box is and how much it holds: it changes with the layout, not when somebody scrolls. */
function layoutOf(box) {
  const viewport = typeof window !== "undefined" ? window.visualViewport : null;
  return [box.clientHeight, box.scrollHeight, box.getBoundingClientRect().top, viewport?.offsetTop, viewport?.height].map((x) => Math.round(x || 0)).join();
}
const HAND_MS = 1000; // this long after a wheel, a finger or a key, a scroll is the person's

/**
 * The shared transcript: final captions with speaker labels, plus text still being
 * recognised for each speaker. Speech shows a microphone icon, typed text a pencil, so the
 * source never depends on colour.
 */
export default function CaptionStream({
  utterances,
  partials,
  participants,
  meId,
  showPlain,
  showGloss,
  tapWords = false,
  device = null, // { role, isOwner, mode, partnerLabel } of this device's participant
  // AUD-4 (flag audio_intent): { enabled, canSign, canReply, decisions, onSign, onCorrect,
  // onAskRepeat }. Without it, every caption shows as before.
  review = null,
  // Deaf-first WP7 (flag workspace): words still being recognised carry a label, the caption box
  // can be scrolled with the keyboard, and whenever the newest caption is not being followed a
  // button leads back to it.
  workspace = false,
  // Deaf-first WP11 (a group conversation): { seats } gives each person's number, shown on their
  // colour before the name; speech nobody can be named for says so. Without it, as before.
  group = null,
}) {
  const { t } = useTranslation();
  const startRef = useRef(null);
  const endRef = useRef(null);
  const boxRef = useRef(null);
  // Not following the newest caption (the person scrolled up to read). State, not only the ref
  // below, because with `workspace` the way back is shown even when nothing new has arrived.
  const [away, setAway] = useState(false);

  const partialEntries = Object.entries(partials).filter(([, text]) => text);

  const pinnedRef = useRef(true); // following the newest caption (not scrolled up to read)
  const layoutRef = useRef(""); // the layout the newest caption was last brought into sight in
  const ownTopRef = useRef(null); // where showLatest itself scrolled to
  const countRef = useRef(utterances.length);
  // Captions that arrived while the person was reading further up (W-7).
  const [unseen, setUnseen] = useState(0);
  const hasPartialsRef = useRef(false);
  hasPartialsRef.current = partialEntries.length > 0;

  // Keep the newest caption in view by scrolling the caption box only: scrolling the page too
  // (scrollIntoView) moved the typing box away while someone was writing. A newest caption
  // taller than the box is shown from its first line, so it can be read from the start.
  // With an on-screen keyboard open, only part of the box may be on the screen (the browser
  // reports what is shown as window.visualViewport). The newest caption then goes in that part:
  // a spacer after the last caption, as tall as the hidden bottom of the box, lets it sit right
  // above the keyboard; one taller than that part starts at its top (W-4, while typing).
  // The browser may also have moved the top of the box off the screen. The first captions of a
  // conversation do not fill the box and stood in that part: a spacer before them brings them down.
  const fitSpacer = (following) => {
    const shown = shownPart(boxRef.current);
    const start = startRef.current;
    const above = `${Math.round(shown.hiddenAbove)}px`;
    // Not while somebody reads further up: the words would move under their eyes.
    if (following && start && start.style.height !== above) start.style.height = above;
    const end = endRef.current;
    const height = `${Math.round(shown.hiddenBelow)}px`;
    if (end && end.style.height !== height) end.style.height = height;
    return shown;
  };
  const showLatest = () => {
    const box = boxRef.current;
    if (!box) return;
    const finals = box.querySelectorAll('[role="log"] > .conv-caption');
    const latest = finals[finals.length - 1];
    const shown = fitSpacer(true);
    const room = shown.cut ? shown.bottom - shown.top - 8 : box.clientHeight;
    if (latest && !hasPartialsRef.current && latest.offsetHeight > room) {
      box.scrollTop += latest.getBoundingClientRect().top - shown.top - 8;
    } else {
      box.scrollTop = box.scrollHeight;
    }
    layoutRef.current = layoutOf(box);
    ownTopRef.current = box.scrollTop; // read back: the browser keeps it within what there is
  };

  // A notice that comes or goes moves the box, or changes what it holds, and keeps its size: no
  // observer tells. So after every change of the page: still following means still in sight.
  useLayoutEffect(() => {
    if (pinnedRef.current && boxRef.current && layoutOf(boxRef.current) !== layoutRef.current) showLatest();
  });

  // A new caption is followed only when the person is following the newest one, or when it is
  // their own words. Someone who scrolled up to read is left where they are, and a button
  // says new captions are below (W-7: the box used to jump to the newest line every time).
  useEffect(() => {
    const added = utterances.length - countRef.current;
    countRef.current = utterances.length;
    const newest = utterances[utterances.length - 1];
    const ownWords = Boolean(newest) && added > 0 && newest.participant_id === meId && !fromOtherPerson(device, newest.source === "speech");
    if (pinnedRef.current || ownWords) {
      pinnedRef.current = true;
      showLatest();
      setUnseen(0);
      setAway(false);
    } else if (added > 0) {
      setUnseen((n) => n + added);
    }
  }, [utterances.length, partials]); // showLatest reads refs, so these are the only triggers

  // With audio_intent, speech without an outcome counts as unclear (fail closed).
  const unclearOf = (u) => Boolean(review?.enabled) && u.source === "speech" && isUncertain(u, { required: true });
  const latestUnclearId = review?.enabled ? [...utterances].reverse().find(unclearOf)?.id : undefined;

  // The box shrinks when suggestions, a notice or the keyboard take room after the last caption
  // arrived; it used to stay where it was and cut the newest caption off. Follow it again,
  // unless the person has scrolled up to read something earlier.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return undefined;
    // Only the person ends the following. The browser scrolls the box too when its size or what is
    // in it changes; that event comes before the observer below has put things right, and used to
    // count as "scrolled up to read", for good (found on an Android emulator by the reviewer).
    // Asked by the layout, not by the finger alone: a screen reader or voice control scrolls
    // without one, and must be able to.
    let hand = -Infinity;
    const onHand = () => {
      hand = performance.now();
    };
    const onScroll = () => {
      if (pinnedRef.current && performance.now() - hand > HAND_MS && layoutOf(box) !== layoutRef.current) {
        showLatest();
        return;
      }
      // The event of showLatest's own scroll: still following, wherever that had to put the caption.
      if (pinnedRef.current && Math.abs(box.scrollTop - ownTopRef.current) < 2) return;
      const finals = box.querySelectorAll('[role="log"] > .conv-caption');
      const latest = finals[finals.length - 1];
      const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
      // Following the newest caption means its first line is in the shown part of the box: not
      // scrolled off the top, and not still below (W-7: a caption below the box counted too, so
      // scrolling up to read still followed every new caption).
      const shown = shownPart(box);
      const top = latest ? latest.getBoundingClientRect().top : NaN;
      // With the keyboard open only a strip of the box may be on the screen. showLatest puts a
      // caption 8 px below its top, so that place counts, however low the strip is.
      const latestTopShown = top >= shown.top - 2 && top < Math.max(shown.bottom - 8, shown.top + 10);
      pinnedRef.current = atEnd || latestTopShown;
      if (pinnedRef.current) setUnseen(0);
      setAway(!pinnedRef.current);
    };
    const observer = new ResizeObserver(() => {
      if (pinnedRef.current) showLatest();
    });
    observer.observe(box);
    box.addEventListener("scroll", onScroll, { passive: true });
    const hands = ["wheel", "touchmove", "keydown", "mousedown"];
    hands.forEach((type) => box.addEventListener(type, onHand, { passive: true }));
    // The on-screen keyboard opening or closing changes the shown part, not the box.
    const viewport = typeof window !== "undefined" ? window.visualViewport : null;
    const onViewport = () => {
      if (pinnedRef.current) showLatest();
      else fitSpacer(false);
    };
    viewport?.addEventListener("resize", onViewport);
    viewport?.addEventListener("scroll", onViewport);
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", onScroll);
      hands.forEach((type) => box.removeEventListener(type, onHand));
      viewport?.removeEventListener("resize", onViewport);
      viewport?.removeEventListener("scroll", onViewport);
    };
  }, []); // once: the observer reads the refs

  return (
    <div className="conv-captions" ref={boxRef} tabIndex={workspace ? 0 : -1}>
      <div ref={startRef} className="conv-captions-start" aria-hidden="true" />
      <div role="log" aria-live="polite" aria-relevant="additions" aria-label={t("conversation.captions", "Captions")}>
        {utterances.length === 0 && partialEntries.length === 0 && (
          <p className="conv-empty">
            {t(
              "conversation.emptyHint",
              "Captions appear here. Type below to speak, or tap Listen so speech becomes text."
            )}
          </p>
        )}
        {utterances.map((u) => {
          const spoken = u.source === "speech";
          const mine = u.participant_id === meId && !fromOtherPerson(device, spoken);
          const unclear = unclearOf(u);
          return (
            <div key={u.id} className={`conv-caption${mine ? " conv-mine" : ""}${unclear ? " conv-uncertain" : ""}`}>
              <div className="conv-speaker">
                {spoken ? <AudioOutlined aria-hidden /> : <EditOutlined aria-hidden />}
                {group && !isUnidentifiedSpeech(u.participant_id === meId ? device : participants[u.participant_id], spoken) && (
                  <PersonNumber number={group.seats[u.participant_id]} />
                )}
                <span>{speakerName(participants, u.participant_id, meId, t, device, spoken, group)}</span>
                <span className="sr-only">
                  {spoken ? t("conversation.said", "said") : t("conversation.wrote", "wrote")}
                </span>
                {/* On the speaker's line, not a line of its own, so the words start higher (W-4). */}
                {unclear && <span className="tm-heard-tag conv-unclear__heard">{t("audio.heard", "Heard")}</span>}
              </div>
              <div className="conv-text">{tapWords ? <TappableText text={u.text} /> : u.text}</div>
              {unclear && <UncertainNote u={u} theirs={!mine} review={review} latest={u.id === latestUnclearId} />}
              {showPlain && u.plain_text && (
                <div className="conv-plain">
                  <strong>{t("conversation.plain", "Plain language")}:</strong> {u.plain_text}
                </div>
              )}
              {showGloss && u.gloss && (
                <div className="conv-gloss">
                  <strong>{t("conversation.gloss", "Gloss")}:</strong> {u.gloss}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {/* Words still being recognised change many times a second: keep them out of the live region. */}
      <div aria-live="off">
        {partialEntries.map(([pid, text]) => (
          <div key={pid} className="conv-caption">
            <div className="conv-speaker">
              <AudioOutlined aria-hidden />
              {group && !isUnidentifiedSpeech(pid === meId ? device : participants[pid], true) && (
                <PersonNumber number={group.seats[pid]} />
              )}
              <span>{speakerName(participants, pid, meId, t, device, true, group)}</span>
              {/* On the speaker's line, so the words keep their height (W-4). Words, not only
                  the italic grey: these may still change (TM-COMM-005). */}
              {workspace && <span className="conv-provisional-tag">{t("conversation.notFinalYet", "Not final yet")}</span>}
            </div>
            <div className="conv-partial">{text}…</div>
          </div>
        ))}
      </div>
      <div ref={endRef} className="conv-captions-end" aria-hidden="true" />
      {(unseen > 0 || (workspace && away)) && (
        <button
          type="button"
          className="conv-new-captions"
          onClick={() => {
            pinnedRef.current = true;
            setUnseen(0);
            setAway(false);
            showLatest();
            // The button goes away: focus stays in the captions, not on the page (W-5).
            boxRef.current?.focus({ preventScroll: true });
          }}
        >
          <DownOutlined aria-hidden />{" "}
          {unseen === 0
            ? t("conversation.jumpToLatest", "Jump to the latest caption")
            : unseen === 1
            ? t("conversation.newCaptionBelow", "New caption below")
            : `${t("conversation.newCaptionsBelow", "New captions below")} (${unseen})`}
        </button>
      )}
    </div>
  );
}
