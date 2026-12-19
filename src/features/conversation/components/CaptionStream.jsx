import React, { useEffect, useRef, useState } from "react";
import { Button, Input, Space } from "antd";
import { AudioOutlined, EditOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import SignWord from "./SignWord";
import { normaliseWord } from "../dictionaryApi";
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

function speakerName(participants, pid, meId, t, device, spoken) {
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
            {review.canSign
              ? t(
                  "audio.correctionSent",
                  "Signed instead of the words heard. Sent to TalkMotion's sign service and OpenAI to put it in sign order. Not sent to the other person or saved in the conversation."
                )
              : t("audio.correctionKept", "Kept on this device only.")}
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
            {review.canSign
              ? t(
                  "audio.correctionWillSend",
                  "Save and sign sends your words to TalkMotion's sign service and OpenAI to put them in sign order. They are not sent to the other person."
                )
              : t("audio.correctionKept", "Kept on this device only.")}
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
}) {
  const { t } = useTranslation();
  const endRef = useRef(null);
  const boxRef = useRef(null);

  const partialEntries = Object.entries(partials).filter(([, text]) => text);

  const pinnedRef = useRef(true); // following the newest caption (not scrolled up to read)
  const hasPartialsRef = useRef(false);
  hasPartialsRef.current = partialEntries.length > 0;

  // Keep the newest caption in view by scrolling the caption box only: scrolling the page too
  // (scrollIntoView) moved the typing box away while someone was writing. A newest caption
  // taller than the box is shown from its first line, so it can be read from the start.
  const showLatest = () => {
    const box = boxRef.current;
    if (!box) return;
    const finals = box.querySelectorAll('[role="log"] > .conv-caption');
    const latest = finals[finals.length - 1];
    if (latest && !hasPartialsRef.current && latest.offsetHeight > box.clientHeight) {
      box.scrollTop += latest.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
    } else {
      box.scrollTop = box.scrollHeight;
    }
  };

  useEffect(() => {
    pinnedRef.current = true;
    showLatest();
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
    const onScroll = () => {
      const finals = box.querySelectorAll('[role="log"] > .conv-caption');
      const latest = finals[finals.length - 1];
      const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
      const latestTopShown = latest && latest.getBoundingClientRect().top >= box.getBoundingClientRect().top - 2;
      pinnedRef.current = atEnd || Boolean(latestTopShown);
    };
    const observer = new ResizeObserver(() => {
      if (pinnedRef.current) showLatest();
    });
    observer.observe(box);
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", onScroll);
    };
  }, []); // once: the observer reads the refs

  return (
    <div className="conv-captions" ref={boxRef}>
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
                <span>{speakerName(participants, u.participant_id, meId, t, device, spoken)}</span>
                <span className="sr-only">
                  {spoken ? t("conversation.said", "said") : t("conversation.wrote", "wrote")}
                </span>
              </div>
              {unclear && <span className="tm-heard-tag conv-unclear__heard">{t("audio.heard", "Heard")}</span>}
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
              <span>{speakerName(participants, pid, meId, t, device, true)}</span>
            </div>
            <div className="conv-partial">{text}…</div>
          </div>
        ))}
      </div>
      <div ref={endRef} />
    </div>
  );
}
