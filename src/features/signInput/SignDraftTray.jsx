import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Button, Segmented, Space, Switch, Tag, Typography } from "antd";
import { CloseOutlined, EditOutlined, SoundOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import useFlag from "../../hooks/useFlag";
import usePreferences, { setPreference } from "../preferences/store";
import { autoSpeakOn } from "../preferences/prefs";
import FingerspellPanel from "./fingerspell/FingerspellPanel";
import useSignModels, { fingerspellingModel } from "./fingerspell/useSignModels";
import SignWordsPanel from "./SignWordsPanel";
import { clearEnough, unsureOf } from "./sentence";
import "./signInput.css";

/**
 * Sign to the camera; what was recognized becomes a draft the signer confirms.
 *
 * Two ways to sign, when both are available:
 *   Signs  whole signs with the signer's own trained model (modality "sign")
 *   Spell  fingerspelling with the shared on-device model from the registry (modality
 *          "fingerspell"; needs the `fingerspelling` flag and a published model)
 *
 * A draft is spoken without a tap only when the person has turned on "Speak automatically when my
 * signs are clear" (off unless they chose it, D-01), every recognized sign was clear
 * (meta.minConfidence, else meta.confidence, at or above CONFIDENCE_FIRM) and the English was not
 * written by the computer (writtenByAI): a countdown of AUTO_SPEAK_SECONDS shows first, with Cancel, so the signer
 * can still stop it. An unclear draft always waits for a tap. Every way out of a draft is reported
 * with the same draft object, so acceptance can be measured (doc 13, M0):
 *   onSpeak({ text, draft })  Speak, or say it as signed / spelled (counted as an edit)
 *   onEdit(draft)             move the draft into the text box to change it first
 *   onReject(draft)           Not this
 * draft: { text, draftId, modality, modelVersion, confidence, recognizeMs, englishMs, shownAt, leftOut? }
 *
 * toEnglish(gloss) turns recognized signs into English; completeWord(letters) offers words for
 * what was spelled. Both resolve to null when the conversation's language layer is off.
 *
 * With the preferences flag the switch is communication.auto_speak_signs in the person's
 * preferences: only a choice of "on" speaks by itself; never chosen (null) means off, so a
 * missing older setting never turns automatic speech on.
 */
export const AUTO_SPEAK_SECONDS = 3;
export const AUTO_SPEAK_KEY = "tm_conv_sign_autospeak";

// Off unless the person turned it on (TM-INV-001, Deaf-first program §10.3): recognition is never
// spoken just because it was produced. "1" is only ever written by the person's own switch.
function readAutoSpeak() {
  try {
    return globalThis.localStorage?.getItem(AUTO_SPEAK_KEY) === "1";
  } catch {
    return false;
  }
}

/** A draft clear enough to speak by itself: every sign (or the spelled word) was recognized firmly. */
export { clearEnough };

const plain = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * English that the language model wrote from the signs (it differs from the signs themselves).
 * AI-written words are never spoken by themselves (owner decision D-01), only after a tap.
 * Spelled words differ only when the signer picked a completion, which is their own choice.
 */
export function writtenByAI(draft) {
  return Boolean(draft) && draft.modality === "sign" && plain(draft.text) !== plain(draft.alt);
}

export default function SignDraftTray({
  toEnglish,
  completeWord,
  onSpeak,
  onEdit,
  onReject,
  onClose,
  onKeepDraft = null,
  disabled = false,
  signedIn = true,
  noAutoSpeak = null,
}) {
  const { t } = useTranslation();
  const spellFlag = useFlag("fingerspelling");
  const signFlag = useFlag("sign_input");
  const clear = useFlag("sign_screen");
  // The API lists each published model only when its flag is on for this person.
  const signModels = useSignModels(spellFlag || signFlag);
  const spellModel = fingerspellingModel(signModels);
  const signsModel = signModels.find((m) => m.kind === "signs") || null;
  const [chosenMode, setMode] = useState(null);
  // The shared sign model needs no classic account; the signer's own models do.
  const canSignWords = signedIn || Boolean(signsModel);
  const mode = chosenMode || (canSignWords || !spellModel ? "signs" : "spell");
  const [draft, setDraft] = useState(null); // { text, alt, modality, meta, shownAt }
  const draftRef = useRef(null);
  draftRef.current = draft;
  // On a phone the sentence appears above the camera, out of sight of the button that finished it:
  // it is brought into view, so that it is read, and a countdown is seen, before anything is said.
  const draftBox = useRef(null);
  useEffect(() => {
    if (draft && clear) draftBox.current?.scrollIntoView?.({ block: "nearest" });
  }, [draft, clear]);
  const prefsOn = useFlag("preferences");
  const [userPrefs] = usePreferences();
  const [legacyAutoSpeak, setAutoSpeakState] = useState(readAutoSpeak);
  // WP12: `noAutoSpeak` is the name of a situation in which nothing is spoken by itself (health
  // care). The person's own setting is neither used nor changed there; the switch says so.
  const blocked = Boolean(noAutoSpeak);
  const autoSpeak = !blocked && (prefsOn ? autoSpeakOn(userPrefs) : legacyAutoSpeak);
  const [countdown, setCountdown] = useState(null); // seconds left before a clear draft is spoken
  const setAutoSpeak = (on) => {
    if (blocked) return;
    if (!on) setCountdown(null);
    if (prefsOn) {
      setPreference("communication.auto_speak_signs", on);
      return;
    }
    setAutoSpeakState(on);
    try {
      globalThis.localStorage?.setItem(AUTO_SPEAK_KEY, on ? "1" : "0");
    } catch {
      // remembered for this visit only
    }
  };

  const onSentence = useCallback((text, gloss, meta) => {
    setDraft({ text, alt: gloss.join(" "), modality: "sign", meta: meta || {}, shownAt: Date.now() });
  }, []);

  const onSpelled = useCallback((text, meta) => {
    setDraft({ text, alt: meta.spelled, modality: "fingerspell", meta, shownAt: Date.now() });
  }, []);

  const draftOut = (d) => ({
    text: d.text,
    draftId: d.meta.draftId || null,
    modality: d.modality,
    modelVersion: d.meta.modelVersion || null,
    confidence: typeof d.meta.confidence === "number" ? d.meta.confidence : null,
    recognizeMs: d.meta.recognizeMs ?? null,
    englishMs: d.meta.englishMs ?? null,
    shownAt: d.shownAt,
    // Wherever these words go, they go with this: they may say the opposite of what was signed.
    ...(d.meta.leftOut > 0 ? { leftOut: d.meta.leftOut } : {}),
  });

  // Deaf-first WP7: a draft still on the screen when signing is closed is handed over as words,
  // not dropped (TM-INV-011). It is not spoken: the countdown ends with this panel.
  const keepRef = useRef(null);
  keepRef.current = () => {
    if (draftRef.current) onKeepDraft?.(draftOut(draftRef.current));
  };
  useEffect(() => () => keepRef.current(), []);

  const speak = (text, { auto = false } = {}) => {
    const d = draftRef.current;
    setCountdown(null);
    if (!d || disabled) return;
    onSpeak({ text, draft: { ...draftOut(d), ...(auto ? { autoSpoken: true } : {}) } });
    setDraft(null);
  };
  const speakRef = useRef(speak);
  speakRef.current = speak;
  const autoRef = useRef({ autoSpeak, disabled });
  autoRef.current = { autoSpeak, disabled };

  // A new clear draft starts the countdown; anything else waits for a tap.
  useEffect(() => {
    const { autoSpeak: on, disabled: off } = autoRef.current;
    setCountdown(draft && on && !off && clearEnough(draft.meta) && !writtenByAI(draft) ? AUTO_SPEAK_SECONDS : null);
  }, [draft]);

  useEffect(() => {
    if (countdown === null) return undefined;
    if (countdown <= 0) {
      const d = draftRef.current;
      if (d) speakRef.current(d.text, { auto: true });
      return undefined;
    }
    const id = setTimeout(() => setCountdown((n) => (n === null ? null : n - 1)), 1000);
    return () => clearTimeout(id);
  }, [countdown]);

  const edit = () => {
    setCountdown(null);
    const d = draftRef.current;
    if (!d) return;
    onEdit(draftOut(d));
    setDraft(null);
  };

  const reject = () => {
    setCountdown(null);
    const d = draftRef.current;
    if (!d) return;
    onReject(draftOut(d));
    setDraft(null);
  };

  const altDiffers = draft && draft.alt && draft.alt.toLowerCase() !== draft.text.toLowerCase();
  const unsure = draft && unsureOf(draft.meta);

  let body;
  if (mode === "spell" && spellModel) {
    body = <FingerspellPanel model={spellModel} onDraft={onSpelled} completeWord={completeWord} />;
  } else if (canSignWords) {
    body = <SignWordsPanel toEnglish={toEnglish} onSentence={onSentence} sharedEntry={signsModel} />;
  } else {
    body = (
      <Typography.Text type="secondary">
        {t(
          "signInput.needsModels",
          "Signing uses your TalkMotion sign models, and this account has none linked. Type instead, or sign in with the account that has your models."
        )}
      </Typography.Text>
    );
  }

  return (
    <section className="tm-si-tray" aria-label={t("signInput.title", "Sign to speak")}>
      <div className="tm-si-head">
        <Typography.Text strong>{t("signInput.title", "Sign to speak")}</Typography.Text>
        {spellModel && (
          <Segmented
            size="small"
            value={mode}
            onChange={setMode}
            options={[
              { label: t("signInput.modeWholeSigns", "Whole signs"), value: "signs" },
              { label: t("signInput.modeSpellWord", "Spell a word"), value: "spell" },
            ]}
            aria-label={t("signInput.mode", "How to sign")}
          />
        )}
        <Button type="text" icon={<CloseOutlined />} onClick={onClose} aria-label={t("signInput.close", "Close signing")} />
      </div>
      <label className="tm-si-autospeak">
        <Switch size="small" checked={autoSpeak} onChange={setAutoSpeak} disabled={blocked} />
        <span>{t("signInput.autoSpeak", "Speak automatically when my signs are clear")}</span>
      </label>
      {blocked && (
        <p className="tm-si-autospeak-off" role="note">
          <strong>{noAutoSpeak}</strong>:{" "}
          {t(
            "signInput.autoSpeakOffHere",
            "on this device nothing is spoken by itself in this conversation. Tap Speak each time. Your own setting stays as it is for other conversations."
          )}
        </p>
      )}
      {autoSpeak && (
        <Typography.Text type="secondary" className="tm-si-autospeak-note">
          {t(
            "signInput.autoSpeakNote",
            "Only when every sign was recognized clearly and nothing was reworded by the computer, after a 3-second countdown you can cancel. Recognition can still be wrong."
          )}
        </Typography.Text>
      )}

      <div className="tm-si-draft" aria-live="polite" ref={draftBox}>
        {draft && (
          <>
            <div className="tm-si-draft-head">
              <Typography.Text type="secondary">{t("signInput.draftLabel", "Ready to say")}</Typography.Text>
              {draft.meta.leftOut > 0 && <Tag color="gold">{t("signInput.leftOut", "A sign that was not recognised is left out here")}</Tag>}
              {unsure && <Tag color="gold">{t("signInput.unsure", "Not sure; check before speaking")}</Tag>}
            </div>
            {autoSpeak && writtenByAI(draft) && (
              <Typography.Text type="secondary" className="tm-si-ai-note">
                {t(
                  "signInput.aiWrittenWaits",
                  "Not spoken by itself: the English was written by the computer from your signs. Check it, then tap Speak."
                )}
              </Typography.Text>
            )}
            {countdown !== null && (
              <div className="tm-si-countdown" role="status">
                <span>{t("signInput.speakingIn", "Speaking in {{n}}…", { n: Math.max(countdown, 0) })}</span>
                <Button size="small" onClick={() => setCountdown(null)}>
                  {t("signInput.cancelAuto", "Cancel")}
                </Button>
              </div>
            )}
            <p className="tm-si-draft-text">{draft.text}</p>
            {altDiffers && (
              <Typography.Text type="secondary" className="tm-si-gloss">
                {draft.modality === "fingerspell" ? t("signInput.asSpelled", "As spelled") : t("signInput.yourSigns", "Your signs")}:{" "}
                {draft.alt}
              </Typography.Text>
            )}
            <Space wrap>
              <Button type="primary" size="large" icon={<SoundOutlined aria-hidden />} onClick={() => speak(draft.text)} disabled={disabled}>
                {countdown !== null ? t("signInput.speakNow", "Speak now") : t("conversation.speak", "Speak")}
              </Button>
              <Button size="large" icon={<EditOutlined aria-hidden />} onClick={edit}>
                {t("signInput.edit", "Edit")}
              </Button>
              <Button size="large" onClick={reject}>
                {t("signInput.notThis", "Not this")}
              </Button>
              {altDiffers && (
                <Button type="link" onClick={() => speak(draft.alt)} disabled={disabled}>
                  {draft.modality === "fingerspell"
                    ? t("signInput.useSpelled", "Say it as spelled")
                    : t("signInput.useSigns", "Say my signs as they are")}
                </Button>
              )}
            </Space>
          </>
        )}
      </div>
      {body}

    </section>
  );
}

SignDraftTray.propTypes = {
  toEnglish: PropTypes.func,
  completeWord: PropTypes.func,
  onSpeak: PropTypes.func.isRequired,
  onEdit: PropTypes.func.isRequired,
  onReject: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onKeepDraft: PropTypes.func,
  disabled: PropTypes.bool,
  signedIn: PropTypes.bool,
};
