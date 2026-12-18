import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import "./audio.css";

export const SOUND_NOTICE_MS = 4000;

/**
 * "Sound, no words" (AUD-4): a sound reached a microphone and nothing was written or signed for it.
 * Shown for a few seconds after each event, in a polite status region.
 */
export default function SoundNotice({ event, name }) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(null);
  useEffect(() => {
    if (!event) return undefined;
    setVisible(event.seq);
    const timer = setTimeout(() => setVisible(null), SOUND_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [event]);
  const showing = Boolean(event) && visible === event.seq;
  return (
    <div className="tm-sound-notice" role="status" aria-live="polite">
      {showing
        ? `${t("audio.soundNoWords", "Sound, no words")}${name ? ` (${name})` : ""}. ${t("audio.nothingSigned", "Nothing was written or signed.")}`
        : ""}
    </div>
  );
}

SoundNotice.propTypes = { event: PropTypes.shape({ seq: PropTypes.number }), name: PropTypes.string };
