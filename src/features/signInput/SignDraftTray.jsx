import React, { useCallback, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Button, Segmented, Space, Tag, Typography } from "antd";
import { CloseOutlined, EditOutlined, SoundOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import useFlag from "../../hooks/useFlag";
import FingerspellPanel from "./fingerspell/FingerspellPanel";
import useSignModels, { fingerspellingModel } from "./fingerspell/useSignModels";
import SignWordsPanel from "./SignWordsPanel";
import { CONFIDENCE_FIRM } from "./sentence";
import "./signInput.css";

/**
 * Sign to the camera; what was recognized becomes a draft the signer confirms.
 *
 * Two ways to sign, when both are available:
 *   Signs  whole signs with the signer's own trained model (modality "sign")
 *   Spell  fingerspelling with the shared on-device model from the registry (modality
 *          "fingerspell"; needs the `fingerspelling` flag and a published model)
 *
 * Nothing is spoken from here without a tap. Every way out of a draft is reported with the same
 * draft object, so acceptance can be measured (doc 13, M0):
 *   onSpeak({ text, draft })  Speak, or say it as signed / spelled (counted as an edit)
 *   onEdit(draft)             move the draft into the text box to change it first
 *   onReject(draft)           Not this
 * draft: { text, draftId, modality, modelVersion, confidence, recognizeMs, englishMs, shownAt }
 *
 * toEnglish(gloss) turns recognized signs into English; completeWord(letters) offers words for
 * what was spelled. Both resolve to null when the conversation's language layer is off.
 */
export default function SignDraftTray({
  toEnglish,
  completeWord,
  onSpeak,
  onEdit,
  onReject,
  onClose,
  disabled = false,
  signedIn = true,
}) {
  const { t } = useTranslation();
  const spellFlag = useFlag("fingerspelling");
  const signFlag = useFlag("sign_input");
  // The API lists each published model only when its flag is on for this person.
  const signModels = useSignModels(spellFlag || signFlag);
  const spellModel = fingerspellingModel(signModels);
  const signsModel = signModels.find((m) => m.kind === "signs") || null;
  const [chosenMode, setMode] = useState(null);
  const mode = chosenMode || (signedIn || !spellModel ? "signs" : "spell");
  const [draft, setDraft] = useState(null); // { text, alt, modality, meta, shownAt }
  const draftRef = useRef(null);
  draftRef.current = draft;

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
  });

  const speak = (text) => {
    const d = draftRef.current;
    if (!d || disabled) return;
    onSpeak({ text, draft: draftOut(d) });
    setDraft(null);
  };

  const edit = () => {
    const d = draftRef.current;
    if (!d) return;
    onEdit(draftOut(d));
    setDraft(null);
  };

  const reject = () => {
    const d = draftRef.current;
    if (!d) return;
    onReject(draftOut(d));
    setDraft(null);
  };

  const altDiffers = draft && draft.alt && draft.alt.toLowerCase() !== draft.text.toLowerCase();
  const unsure = draft && typeof draft.meta.confidence === "number" && draft.meta.confidence < CONFIDENCE_FIRM;

  let body;
  if (mode === "spell" && spellModel) {
    body = <FingerspellPanel model={spellModel} onDraft={onSpelled} completeWord={completeWord} />;
  } else if (signedIn) {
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
              { label: t("signInput.modeSigns", "Signs"), value: "signs" },
              { label: t("signInput.modeSpell", "Spell"), value: "spell" },
            ]}
            aria-label={t("signInput.mode", "How to sign")}
          />
        )}
        <Button type="text" icon={<CloseOutlined />} onClick={onClose} aria-label={t("signInput.close", "Close signing")} />
      </div>

      {body}

      <div className="tm-si-draft" aria-live="polite">
        {draft && (
          <>
            <div className="tm-si-draft-head">
              <Typography.Text type="secondary">{t("signInput.draftLabel", "Ready to say")}</Typography.Text>
              {unsure && <Tag color="gold">{t("signInput.unsure", "Not sure; check before speaking")}</Tag>}
            </div>
            <p className="tm-si-draft-text">{draft.text}</p>
            {altDiffers && (
              <Typography.Text type="secondary" className="tm-si-gloss">
                {draft.modality === "fingerspell" ? t("signInput.asSpelled", "As spelled") : t("signInput.yourSigns", "Your signs")}:{" "}
                {draft.alt}
              </Typography.Text>
            )}
            <Space wrap>
              <Button type="primary" size="large" icon={<SoundOutlined />} onClick={() => speak(draft.text)} disabled={disabled}>
                {t("conversation.speak", "Speak")}
              </Button>
              <Button size="large" icon={<EditOutlined />} onClick={edit}>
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
  disabled: PropTypes.bool,
  signedIn: PropTypes.bool,
};
