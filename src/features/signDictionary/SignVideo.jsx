import React, { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";

/** A sign video: the browser's own controls (play, pause, full screen), and half speed. It does
 *  not start by itself. */
export default function SignVideo({ url, label }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [slow, setSlow] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = slow ? 0.5 : 1;
  }, [slow, url]);

  if (broken) return <p>{t("signs.videoBroken", "This video cannot be played right now.")}</p>;
  return (
    <div className="signs-video">
      <video
        ref={ref}
        src={url}
        controls
        loop
        muted
        playsInline
        preload="metadata"
        aria-label={label}
        onError={() => setBroken(true)}
        onLoadedMetadata={(e) => {
          e.currentTarget.playbackRate = slow ? 0.5 : 1;
        }}
      />
      <label className="signs-check">
        <input type="checkbox" checked={slow} onChange={(e) => setSlow(e.target.checked)} />
        <span>{t("signs.slow", "Slow")}</span>
      </label>
    </div>
  );
}

SignVideo.propTypes = { url: PropTypes.string.isRequired, label: PropTypes.string.isRequired };
