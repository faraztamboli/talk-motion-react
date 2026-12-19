import React, { useEffect, useRef, useState } from "react";
import { AudioOutlined, DownOutlined, EditOutlined } from "@ant-design/icons";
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
 * The part of the caption box a person can see: the box, less what an on-screen keyboard covers
 * (window.visualViewport is the part of the page on the screen). hiddenBelow is how much of the
 * box's bottom is under the keyboard.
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
  if (!(bottom > top)) return { top: r.top, bottom: r.bottom, hiddenBelow: 0, cut: false };
  return { top, bottom, hiddenBelow: Math.max(0, r.bottom - bottom), cut: top > r.top + 1 || bottom < r.bottom - 1 };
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
  const fitSpacer = () => {
    const shown = shownPart(boxRef.current);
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
    const shown = fitSpacer();
    const room = shown.cut ? shown.bottom - shown.top - 8 : box.clientHeight;
    if (latest && !hasPartialsRef.current && latest.offsetHeight > room) {
      box.scrollTop += latest.getBoundingClientRect().top - shown.top - 8;
    } else {
      box.scrollTop = box.scrollHeight;
    }
  };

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
    } else if (added > 0) {
      setUnseen((n) => n + added);
    }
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
      // Following the newest caption means its first line is in the shown part of the box: not
      // scrolled off the top, and not still below (W-7: a caption below the box counted too, so
      // scrolling up to read still followed every new caption).
      const shown = shownPart(box);
      const top = latest ? latest.getBoundingClientRect().top : NaN;
      const latestTopShown = top >= shown.top - 2 && top < shown.bottom - 8;
      pinnedRef.current = atEnd || latestTopShown;
      if (pinnedRef.current) setUnseen(0);
    };
    const observer = new ResizeObserver(() => {
      if (pinnedRef.current) showLatest();
    });
    observer.observe(box);
    box.addEventListener("scroll", onScroll, { passive: true });
    // The on-screen keyboard opening or closing changes the shown part, not the box.
    const viewport = typeof window !== "undefined" ? window.visualViewport : null;
    const onViewport = () => {
      if (pinnedRef.current) showLatest();
      else fitSpacer();
    };
    viewport?.addEventListener("resize", onViewport);
    viewport?.addEventListener("scroll", onViewport);
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", onScroll);
      viewport?.removeEventListener("resize", onViewport);
      viewport?.removeEventListener("scroll", onViewport);
    };
  }, []); // once: the observer reads the refs

  return (
    <div className="conv-captions" ref={boxRef} tabIndex={-1}>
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
      <div ref={endRef} className="conv-captions-end" aria-hidden="true" />
      {unseen > 0 && (
        <button
          type="button"
          className="conv-new-captions"
          onClick={() => {
            pinnedRef.current = true;
            setUnseen(0);
            showLatest();
            // The button goes away: focus stays in the captions, not on the page (W-5).
            boxRef.current?.focus({ preventScroll: true });
          }}
        >
          <DownOutlined aria-hidden />{" "}
          {unseen === 1
            ? t("conversation.newCaptionBelow", "New caption below")
            : `${t("conversation.newCaptionsBelow", "New captions below")} (${unseen})`}
        </button>
      )}
    </div>
  );
}
