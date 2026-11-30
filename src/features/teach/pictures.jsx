/**
 * Pictures for classrooms and courses: covers made from the videos inside them, the ASL signer
 * chip, and the welcome-video card. Everything here is decorative or labelled in words too, so
 * nothing depends on seeing a colour or a picture.
 */
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { PlayCircleFilled } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { SignerFigure } from "./LessonThumb";

/** Deep colours, all with at least 4.5:1 contrast against white text. */
export const COVER_COLORS = ["#15803d", "#c2410c", "#0369a1", "#7c3aed", "#b45309", "#0e7490", "#be123c", "#312e81"];

export function coverColor(seed) {
  const text = String(seed ?? "");
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return COVER_COLORS[h % COVER_COLORS.length];
}

function CoverImage({ src }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="tm-cover__cell tm-cover__cell--blank" />;
  return (
    <span className="tm-cover__cell">
      <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
    </span>
  );
}

/**
 * A cover from up to four video thumbnails, or a coloured panel with the name's first letter
 * when there are none. `seed` keeps each classroom's colour the same everywhere.
 */
export function CoverMosaic({ images = [], seed, name = "", children, className = "" }) {
  const shown = images.slice(0, 4);
  const layout = shown.length >= 3 ? "four" : shown.length === 2 ? "two" : shown.length === 1 ? "one" : "none";
  return (
    <div className={`tm-cover tm-cover--${layout} ${className}`} style={{ background: coverColor(seed ?? name) }} aria-hidden="true">
      {layout === "none" ? (
        <span className="tm-cover__letter">{(name.trim()[0] || "•").toUpperCase()}</span>
      ) : (
        <>
          {shown.map((src, i) => (
            <CoverImage key={`${src}-${i}`} src={src} />
          ))}
          {shown.length === 3 && <span className="tm-cover__cell tm-cover__cell--blank" />}
        </>
      )}
      {children}
    </div>
  );
}

/** "ASL signer" chip, shown when at least one video has a signer. */
export function SignerChip({ label }) {
  const { t } = useTranslation();
  return (
    <span className="tm-signer-chip">
      <span className="tm-signer-chip__figure" aria-hidden="true">
        <SignerFigure />
      </span>
      {label || t("teach.pictures.signed", "ASL signer")}
    </span>
  );
}

/** "12 videos · 5 with a signer", from whatever the server told us. */
export function mediaSummary(t, item) {
  if (!item.videoCount) return null; // unknown (older server) or none yet: say nothing
  const videos = t("teach.courses.videos", "{{count}} videos", { count: item.videoCount, defaultValue_one: "{{count}} video" });
  if (!item.signedCount) return videos;
  return `${videos} · ${t("teach.pictures.withSigner", "{{count}} with a signer", { count: item.signedCount })}`;
}

/**
 * The classroom's welcome video: its picture with a play button and the signer badge, opening
 * the video. Teachers get a "Change" action and a warning when the class can't watch it.
 */
export function WelcomeCard({ welcome, onChange, canChange, linkState }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const link = `/video-subtitles/library/${welcome.recordingId}`;
  return (
    <figure className="tm-welcome">
      <Link to={link} state={linkState} className="tm-welcome__media" aria-label={t("teach.welcome.watch", "Watch the welcome video: {{title}}", { title: welcome.title })}>
        {welcome.thumbnailUrl && !failed ? (
          <img src={welcome.thumbnailUrl} alt="" onError={() => setFailed(true)} />
        ) : (
          <span className="tm-welcome__blank" />
        )}
        <span className="tm-welcome__play" aria-hidden="true">
          <PlayCircleFilled />
        </span>
        {welcome.signed && (
          <span className="tm-thumb__signer" aria-hidden="true">
            <SignerFigure />
            <span className="tm-thumb__signer-label">ASL</span>
          </span>
        )}
      </Link>
      <figcaption className="tm-welcome__caption">
        <span>
          <strong>{t("teach.welcome.title", "Welcome video")}</strong>
          {welcome.signed ? ` · ${t("teach.welcome.inSign", "in ASL")}` : null}
        </span>
        {canChange && (
          <button type="button" className="tm-welcome__change" onClick={onChange}>
            {t("teach.welcome.change", "Change")}
          </button>
        )}
      </figcaption>
      {canChange && !welcome.isPublic && (
        <p className="tm-welcome__warn">
          {t("teach.welcome.private", "Only you can watch this video. Make it public in My videos so your class can see it.")}
        </p>
      )}
    </figure>
  );
}

/** The product in one picture: a video with an ASL signer beside it and captions under it. */
export function SignedVideoPicture({ image }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  return (
    <figure className="tm-demo" aria-label={t("teach.demo.label", "A lesson video with an ASL signer beside it and captions underneath")}>
      <div className="tm-demo__video">
        {image && !failed ? <img src={image} alt="" onError={() => setFailed(true)} /> : <span className="tm-demo__blank" />}
        <span className="tm-demo__caption" aria-hidden="true">
          {t("teach.demo.caption", "Teachers add a signer and captions to their videos.")}
        </span>
      </div>
      <div className="tm-demo__signer" aria-hidden="true">
        <SignerFigure />
        <span className="tm-thumb__signer-label">ASL</span>
      </div>
    </figure>
  );
}
