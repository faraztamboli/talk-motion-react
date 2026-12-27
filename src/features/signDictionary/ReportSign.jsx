import React, { useId, useState } from "react";
import PropTypes from "prop-types";
import { Button, Input } from "antd";
import { FlagOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import AccessibleModal from "../../components/accessibility/AccessibleModal";
import { reportGenerated, reportLibraryVideo, reportRecording } from "./api";
import { REASONS, useReason } from "./words";
import "./signDictionary.css";

/**
 * "This sign is wrong" (TM-SIGN-007): about a recording in the dictionary, about a `video` of the
 * library for `word`, or, without either, about a word the computer signed, which the person writes
 * down. A sign reviewer reads it. "This video should not be here" takes a recording out of the
 * dictionary until a reviewer has looked; nothing else is taken away by a report alone.
 */
export default function ReportSign({ recordingId, word, video }) {
  const { t } = useTranslation();
  const reason = useReason();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("");
  const [note, setNote] = useState("");
  const [which, setWhich] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);

  const start = () => {
    setWhy("");
    setNote("");
    setWhich("");
    setError(null);
    setSent(false);
    setOpen(true);
  };
  const send = async () => {
    if (!recordingId && !video && !which.trim()) {
      setError(t("signs.report.needWord", "Write which word was signed wrong."));
      return;
    }
    if (!why) {
      setError(t("signs.report.needReason", "Choose what is wrong."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (recordingId) await reportRecording(recordingId, why, note.trim());
      else if (video) await reportLibraryVideo(word, video, why, note.trim());
      else await reportGenerated(which.trim(), why, note.trim());
      setOpen(false);
      setSent(true);
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  };

  const name = t("signs.report.open", "Report a wrong sign");
  return (
    <span className="signs-report">
      <Button icon={<FlagOutlined aria-hidden />} onClick={start} aria-label={word ? `${name}: ${word}` : name}>
        {name}
      </Button>
      <span role="status">{sent ? t("signs.report.sent", "Thank you. A sign reviewer can read your report.") : ""}</span>
      <AccessibleModal
        open={open}
        onClose={() => setOpen(false)}
        onOk={send}
        okText={t("signs.report.send", "Send the report")}
        confirmLoading={busy}
        title={word ? `${name}: ${word}` : name}
      >
        {!recordingId && !video && (
          <label className="signs-field">
            {t("signs.report.which", "Which word was signed wrong?")}
            <Input value={which} maxLength={80} onChange={(e) => setWhich(e.target.value)} />
          </label>
        )}
        <fieldset className="signs-choices">
          <legend>{t("signs.report.why", "What is wrong?")}</legend>
          {REASONS.map(([key, text]) => (
            <label key={key} className="signs-check">
              <input type="radio" name={`${ids}why`} checked={why === key} onChange={() => setWhy(key)} />
              <span>{t(`signs.report.reason.${key}`, text)}</span>
            </label>
          ))}
        </fieldset>
        <label className="signs-field">
          {t("signs.report.note", "Tell us more, if you want to")}
          <Input.TextArea value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && (
          <p role="alert" className="signs-error">
            {error}
          </p>
        )}
      </AccessibleModal>
    </span>
  );
}

ReportSign.propTypes = { recordingId: PropTypes.string, word: PropTypes.string, video: PropTypes.string };
