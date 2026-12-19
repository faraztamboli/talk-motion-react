import React, { useEffect, useRef } from "react";
import { AudioOutlined, EditOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import SignWord from "./SignWord";
import { normaliseWord } from "../dictionaryApi";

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
          return (
            <div key={u.id} className={`conv-caption${mine ? " conv-mine" : ""}`}>
              <div className="conv-speaker">
                {spoken ? <AudioOutlined aria-hidden /> : <EditOutlined aria-hidden />}
                <span>{speakerName(participants, u.participant_id, meId, t, device, spoken)}</span>
                <span className="sr-only">
                  {spoken ? t("conversation.said", "said") : t("conversation.wrote", "wrote")}
                </span>
              </div>
              <div className="conv-text">{tapWords ? <TappableText text={u.text} /> : u.text}</div>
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
