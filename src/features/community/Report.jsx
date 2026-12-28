import React, { useId, useState } from "react";
import PropTypes from "prop-types";
import { Button, Input } from "antd";
import { FlagOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import AccessibleModal from "../../components/accessibility/AccessibleModal";
import { blockPerson, reportPost } from "./api";
import { DANGER, REASONS, useReason } from "./words";

/** Report a post or an answer, and block who wrote it in the same step if wanted. */
export default function Report({ postId, person, onDone }) {
  const { t } = useTranslation();
  const reason = useReason();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("");
  const [note, setNote] = useState("");
  const [block, setBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const start = () => {
    setWhy("");
    setNote("");
    setBlock(false);
    setError(null);
    setOpen(true);
  };
  const send = async () => {
    if (!why) {
      setError(t("community.report.need", "Choose what is wrong."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await reportPost(postId, why, note.trim());
    } catch (err) {
      setError(reason(err));
      setBusy(false);
      return;
    }
    // The report is in; whether the block worked is said by itself.
    let blocked = false;
    if (block) blocked = await blockPerson(person.id).then(() => true, () => false);
    setBusy(false);
    setOpen(false);
    const thanks = t("community.report.sent", "Thank you. A moderator will read your report. The page tells you what was decided under “You and this community”.");
    const also = !block
      ? ""
      : blocked
        ? t("community.report.blocked", { defaultValue: "You have blocked {{name}}.", name: person.name })
        : t("community.report.notBlocked", { defaultValue: "{{name}} could not be blocked. Try that again.", name: person.name });
    onDone([thanks, also].filter(Boolean).join(" "), blocked);
  };

  const text = t("community.report.open", "Report");
  return (
    <>
      <Button icon={<FlagOutlined aria-hidden />} onClick={start} aria-label={`${text}: ${person.name}`}>
        {text}
      </Button>
      <AccessibleModal
        open={open}
        onClose={() => setOpen(false)}
        onOk={send}
        okText={t("community.report.send", "Send the report")}
        confirmLoading={busy}
        title={t("community.report.what", { defaultValue: "Report what {{name}} wrote", name: person.name })}
      >
        <fieldset className="community-choices">
          <legend>{t("community.report.why", "What is wrong?")}</legend>
          {REASONS.map(([key, words]) => (
            <label key={key} className="community-check">
              <input type="radio" name={`${ids}why`} checked={why === key} onChange={() => setWhy(key)} />
              <span>{t(`community.reason.${key}`, words)}</span>
            </label>
          ))}
        </fieldset>
        {DANGER.includes(why) && (
          <p className="community-note" role="status">
            {t(
              "community.report.danger",
              "If someone is in danger now, contact the emergency services where they are. Moderators are not here all the time."
            )}
          </p>
        )}
        <label className="community-field">
          {t("community.report.note", "Tell the moderators more, if you want to")}
          <Input.TextArea value={note} maxLength={500} rows={3} dir="auto" onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="community-check">
          <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} />
          <span>{t("community.report.block", { defaultValue: "Also block {{name}}: you do not see each other here any more.", name: person.name })}</span>
        </label>
        <p>{t("community.report.secret", "Moderators see what you write here, but not who reported. The person is not told who reported them.")}</p>
        {error && (
          <p role="alert" className="community-error">
            {error}
          </p>
        )}
      </AccessibleModal>
    </>
  );
}

Report.propTypes = {
  postId: PropTypes.string.isRequired,
  person: PropTypes.shape({ id: PropTypes.string.isRequired, name: PropTypes.string.isRequired }).isRequired,
  onDone: PropTypes.func.isRequired,
};
