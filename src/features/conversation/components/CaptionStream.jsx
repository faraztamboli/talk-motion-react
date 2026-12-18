import React, { useEffect, useRef, useState } from "react";
import { Button, Input, Space } from "antd";
import { AudioOutlined, EditOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import SignWord from "./SignWord";
import { normaliseWord } from "../dictionaryApi";
import { isUncertain, uncertainWhy } from "../../audio/acceptance";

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
 * correct it first (the heard words stay shown), or ask the speaker to say it again.
 */
function UncertainNote({ u, theirs, review }) {
  const { t } = useTranslation();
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
  const why = uncertainWhy(u.acceptance?.reasons, t);
  const save = (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    review.onCorrect(u, text);
    stopEditing();
  };
  return (
    <div className="conv-unclear">
      <p className="conv-unclear__label">
        <QuestionCircleOutlined aria-hidden /> <strong>{t("audio.unclear", "Speech unclear")}.</strong> {why}{" "}
        {!decision && t("audio.notAutomatic", "Not signed or answered automatically.")}
      </p>
      {decision?.how === "confirmed" && <p className="conv-unclear__decision">{t("audio.youSigned", "You chose to sign this.")}</p>}
      {decision?.how === "corrected" && (
        <p className="conv-unclear__decision">
          {t("audio.youCorrected", "You corrected this to:")} “{decision.text}”
        </p>
      )}
      {theirs && editing && (
        <form className="conv-unclear__edit" onSubmit={save}>
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label={t("audio.correctLabel", "What was said")}
            maxLength={1000}
            ref={inputRef}
          />
          <Button htmlType="submit" type="primary" size="small">
            {review.canSign ? t("audio.saveAndSign", "Save and sign") : t("audio.save", "Save")}
          </Button>
          <Button size="small" onClick={stopEditing}>
            {t("audio.cancel", "Cancel")}
          </Button>
        </form>
      )}
      {theirs && !editing && (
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

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [utterances.length, partials]);

  const partialEntries = Object.entries(partials).filter(([, text]) => text);

  return (
    <div className="conv-captions">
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
          const unclear = Boolean(review?.enabled) && spoken && isUncertain(u);
          return (
            <div key={u.id} className={`conv-caption${mine ? " conv-mine" : ""}${unclear ? " conv-uncertain" : ""}`}>
              <div className="conv-speaker">
                {spoken ? <AudioOutlined aria-hidden /> : <EditOutlined aria-hidden />}
                <span>{speakerName(participants, u.participant_id, meId, t, device, spoken)}</span>
                <span className="sr-only">
                  {spoken ? t("conversation.said", "said") : t("conversation.wrote", "wrote")}
                </span>
              </div>
              <div className="conv-text">{tapWords ? <TappableText text={u.text} /> : u.text}</div>
              {unclear && <UncertainNote u={u} theirs={!mine} review={review} />}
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
