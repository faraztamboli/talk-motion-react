import React, { useState } from "react";
import { ExperimentOutlined, PlayCircleFilled } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

/** Tile colours for lessons without a thumbnail (models, or the server hasn't sent a video id). */
const TILE_COLORS = ["#15803d", "#c2410c", "#0369a1", "#7c3aed", "#b45309", "#0e7490", "#be123c", "#312e81"];

/** A small drawn signer: head, shoulders and two raised hands. Decorative. */
export function SignerFigure() {
  return (
    <svg viewBox="0 0 40 44" aria-hidden="true" focusable="false">
      <circle cx="20" cy="15" r="7" fill="#9a3412" />
      <path d="M4 44c0-11 7-17 16-17s16 6 16 17z" fill="#9a3412" />
      <rect x="27" y="14" width="7" height="13" rx="3.5" fill="#ea580c" transform="rotate(20 30.5 20.5)" />
      <rect x="5" y="22" width="6" height="11" rx="3" fill="#ea580c" transform="rotate(-25 8 27.5)" />
    </svg>
  );
}

/**
 * A lesson's picture: the YouTube thumbnail (or a coloured tile), its number, and a signer
 * badge in the corner when it has an ASL signer, like a TV interpreter: a recorded signer, or
 * someone signing in the video itself (`signedInVideo`).
 * `showMissing` adds a "No signer yet" mark for teachers.
 */
export default function LessonThumb({ lesson, number, large = false, showMissing = false }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const hasImage = Boolean(lesson.thumbnailUrl) && !failed;
  const color = TILE_COLORS[((number || 1) - 1) % TILE_COLORS.length];

  return (
    <div className={`tm-thumb${large ? " tm-thumb--large" : ""}`} style={hasImage ? undefined : { background: color }}>
      {hasImage ? (
        <img src={lesson.thumbnailUrl} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="tm-thumb__icon" aria-hidden="true">
          {lesson.type === "model" ? <ExperimentOutlined /> : <PlayCircleFilled />}
        </span>
      )}
      {large && hasImage && (
        <span className="tm-thumb__play" aria-hidden="true">
          <PlayCircleFilled />
        </span>
      )}
      {number ? (
        <span className="tm-thumb__num" aria-hidden="true">
          {number}
        </span>
      ) : null}
      {lesson.signed === true && (
        <span
          className="tm-thumb__signer"
          title={lesson.signedInVideo ? t("teach.lesson.signedInVideo", "Signed in the video") : undefined}
        >
          <SignerFigure />
          <span className="tm-thumb__signer-label" aria-hidden="true">
            ASL
          </span>
          <span className="tm-visually-hidden">
            {lesson.signedInVideo
              ? t("teach.lesson.signedInVideo", "Signed in the video")
              : t("teach.lesson.hasSigner", "Has an ASL signer")}
          </span>
        </span>
      )}
      {showMissing && lesson.type === "recording" && lesson.signed === false && (
        <span className="tm-thumb__missing">{t("teach.lesson.noSigner", "No signer yet")}</span>
      )}
    </div>
  );
}
