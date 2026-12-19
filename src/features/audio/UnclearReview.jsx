import React, { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Button, Input, Space } from "antd";
import { QuestionCircleOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { uncertainWhy } from "./acceptance";
import "./audio.css";

/**
 * Words the Translator heard but is not sure were said (AUD-4): shown with the reason, and
 * signed only if the person chooses, as heard or as they corrected them. The heard words stay on
 * screen next to a correction, so what was recognised and what was signed are never confused.
 */
export default function UnclearReview({ text, reasons, onSign, onDiscard }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const inputRef = useRef(null);
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);
  useEffect(() => {
    setDraft(text);
    setEditing(false);
  }, [text]);

  const save = (event) => {
    event.preventDefault();
    const value = draft.trim();
    if (value) onSign(value, value === text ? "confirmed" : "corrected");
  };

  return (
    <div className="tm-unclear" role="group" aria-label={t("audio.unclear", "Speech unclear")}>
      <p className="tm-unclear__label">
        <QuestionCircleOutlined aria-hidden /> <strong>{t("audio.unclear", "Speech unclear")}.</strong> {uncertainWhy(reasons, t)}{" "}
        {t("audio.notSigned", "Not signed.")}
      </p>
      <p className="tm-tr-output-text">
        <span className="tm-heard-tag">{t("audio.heard", "Heard")}</span> “{text}”
      </p>
      {editing ? (
        <form className="tm-unclear__edit" onSubmit={save}>
          <Input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label={t("audio.correctLabel", "What was said")}
            aria-describedby="tm-unclear-note"
            maxLength={1000}
          />
          <Button htmlType="submit" type="primary" size="small">
            {t("audio.saveAndSign", "Save and sign")}
          </Button>
          <Button size="small" onClick={() => setEditing(false)}>
            {t("audio.cancel", "Cancel")}
          </Button>
          <p className="tm-unclear__note" id="tm-unclear-note">
            {t(
              "audio.translatorCorrectionWillSend",
              "Save and sign sends your words to TalkMotion's sign service and OpenAI to put them in sign order."
            )}
          </p>
        </form>
      ) : (
        <Space wrap size="small">
          <Button size="small" type="primary" onClick={() => onSign(text, "confirmed")}>
            {t("audio.signIt", "Sign it")}
          </Button>
          <Button size="small" onClick={() => setEditing(true)}>
            {t("audio.correct", "Correct the words")}
          </Button>
          <Button size="small" onClick={onDiscard}>
            {t("audio.discard", "Don't sign")}
          </Button>
        </Space>
      )}
    </div>
  );
}

UnclearReview.propTypes = {
  text: PropTypes.string.isRequired,
  reasons: PropTypes.arrayOf(PropTypes.string),
  onSign: PropTypes.func.isRequired,
  onDiscard: PropTypes.func.isRequired,
};
