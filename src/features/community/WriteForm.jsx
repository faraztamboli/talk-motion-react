import React, { useId, useState } from "react";
import PropTypes from "prop-types";
import { Button, Input } from "antd";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useListRecordingsQuery } from "../videoSubtitles/recordingsApi";
import { useReason } from "./words";

const MOST = 2000;

/** The person's own videos that everyone may watch: the others would not open for the people here. */
function OwnVideos({ value, onChange }) {
  const { t } = useTranslation();
  const { data, isError } = useListRecordingsQuery({ scope: "mine", page: 1, pageSize: 100 });
  const videos = (data?.rows || []).filter((v) => v.visibility === "public" || (v.visibility === null && v.isPublic));
  if (isError) return <p>{t("community.write.noVideos", "Your videos cannot be shown now. You can still write.")}</p>;
  if (!data) return null;
  if (videos.length === 0) {
    return (
      <p>
        {t("community.write.none", "To sign instead of writing, make a video that everyone may watch. Then you can choose it here.")}{" "}
        <Link to="/video-subtitles/designer">{t("community.write.make", "Make a video")}</Link>
      </p>
    );
  }
  return (
    <label className="community-field">
      {t("community.write.video", "A signed video of yours")}
      <select className="community-select" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t("community.write.noVideo", "No video")}</option>
        {videos.map((v) => (
          <option key={v.id} value={v.id}>
            {v.title}
          </option>
        ))}
      </select>
      <span>{t("community.write.videoNote", "Only your videos that everyone may watch are in this list.")}</span>
    </label>
  );
}

OwnVideos.propTypes = { value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired };

/** Words, a signed video, or both. What was written stays in the box when it could not be sent. */
export default function WriteForm({ label, sendText, onSend }) {
  const { t } = useTranslation();
  const reason = useReason();
  const countId = useId();
  const [text, setText] = useState("");
  const [video, setVideo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() && !video) {
      setError(t("community.write.empty", "Write something, or choose a signed video."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSend(text.trim(), video ? Number(video) : null);
      setText("");
      setVideo("");
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="community-box">
      <label className="community-field">
        {label}
        <Input.TextArea
          rows={3}
          dir="auto"
          maxLength={MOST}
          value={text}
          aria-describedby={countId}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <p id={countId} className="community-small">
        {t("community.write.left", { defaultValue: "{{left}} of {{most}} characters left.", left: MOST - text.length, most: MOST })}
      </p>
      <OwnVideos value={video} onChange={setVideo} />
      {error && (
        <p role="alert" className="community-error">
          {error} {t("community.write.kept", "Your words are still here.")}
        </p>
      )}
      <Button type="primary" htmlType="submit" loading={busy}>
        {sendText}
      </Button>
    </form>
  );
}

WriteForm.propTypes = { label: PropTypes.string.isRequired, sendText: PropTypes.string.isRequired, onSend: PropTypes.func.isRequired };
