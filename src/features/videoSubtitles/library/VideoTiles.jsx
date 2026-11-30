import React from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import useNavState from "../../../hooks/useNavState";
import LessonThumb from "../../teach/LessonThumb";
import "../../teach/teach.css";

/** Signed when a take was recorded; unknown (no badge either way) when the server didn't say. */
export function isSigned(recording) {
  if (recording.signedInVideo) return true;
  if (recording.shotCount === null || recording.shotCount === undefined) return null;
  return recording.shotCount > 0;
}

/**
 * A row of videos as thumbnails with the ASL signer badge, a title link and the YouTube
 * channel. Used on Home ("Your videos") and under a video ("More videos to watch").
 */
export default function VideoTiles({ videos, className = "" }) {
  const navState = useNavState();
  return (
    <ul className={`tm-lesson-grid tm-video-tiles ${className}`.trim()}>
      {videos.map((v) => {
        const link = `/video-subtitles/library/${v.id}`;
        const lesson = { type: "recording", thumbnailUrl: v.thumbnailUrl, signed: isSigned(v), signedInVideo: Boolean(v.signedInVideo) };
        return (
          <li key={v.id} className="tm-lesson-card">
            <Link to={link} state={navState} className="tm-lesson-card__media" tabIndex={-1} aria-hidden="true">
              <LessonThumb lesson={lesson} />
            </Link>
            <div className="tm-lesson-card__body">
              <Link to={link} state={navState} className="tm-lesson-card__title">
                {v.title}
              </Link>
              {v.youtubeAuthor && <p className="tm-lesson-card__desc">{v.youtubeAuthor}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

VideoTiles.propTypes = {
  videos: PropTypes.arrayOf(PropTypes.object).isRequired,
  className: PropTypes.string,
};
