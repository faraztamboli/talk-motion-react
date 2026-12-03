/**
 * My videos before there is anything in it, picture-first like the empty My classrooms and My
 * courses pages: what making a video means (a picture of a video with a signer and captions, three
 * steps, one button), then real videos anyone can watch now. "Shared with me" gets a short note.
 */
import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "antd";
import {
  CompassOutlined,
  SearchOutlined,
  FontSizeOutlined,
  PlayCircleFilled,
  PlusOutlined,
  ShareAltOutlined,
  VideoCameraAddOutlined,
  YoutubeOutlined,
} from "@ant-design/icons";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { useListRecordingsQuery } from "../recordingsApi";
import { SignedVideoPicture } from "../../teach/pictures";
import VideoTiles from "./VideoTiles";
import "../../teach/teach.css";

const PUBLIC_VIDEOS = { scope: "public", search: "", page: 1, pageSize: 4 };

/** Up to four public videos to watch now. Nothing while loading, on error, or when there are none. */
export function VideosToWatch({ title }) {
  const { t } = useTranslation();
  const { data, error } = useListRecordingsQuery(PUBLIC_VIDEOS);
  const videos = (!error && data?.rows) || [];
  if (!videos.length) return null;
  return (
    <section className="tm-open" aria-labelledby="tm-watch-title">
      <div className="tm-open__head">
        <h2 id="tm-watch-title" className="tm-open__title">
          {title || t("subtitles.library.emptyWatchTitle", "Videos you can watch now")}
        </h2>
        <Link to="/video-subtitles/library" className="tm-open__more">
          {t("subtitles.library.emptyWatchAll", "See all videos")}
        </Link>
      </div>
      <VideoTiles videos={videos} className="tm-home-videos" />
    </section>
  );
}

/** "Made by me" with no videos yet. */
export default function MyVideosEmpty() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data } = useListRecordingsQuery(PUBLIC_VIDEOS);
  const picture = data?.rows?.find((r) => r.thumbnailUrl)?.thumbnailUrl || null;
  const steps = [
    { icon: <YoutubeOutlined />, text: t("subtitles.library.emptyStep1", "Pick a YouTube video") },
    { icon: <VideoCameraAddOutlined />, text: t("subtitles.library.emptyStep2", "Add your signing") },
    { icon: <FontSizeOutlined />, text: t("subtitles.library.emptyStep3", "Add captions") },
    { icon: <ShareAltOutlined />, text: t("subtitles.library.emptyStep4", "Share it") },
  ];
  return (
    <>
      <section className="tm-hero tm-hero--inline" aria-labelledby="tm-videos-empty-title">
        <div className="tm-hero__text">
          <span className="tm-pill">
            <VideoCameraAddOutlined aria-hidden="true" /> {t("subtitles.library.emptyBadge", "Your videos")}
          </span>
          <h2 id="tm-videos-empty-title" className="tm-hero__title">
            {t("subtitles.library.emptyTitle", "Make your first video.")}
          </h2>
          <p className="tm-hero__lead">
            {t(
              "subtitles.library.emptyLead",
              "Pick any YouTube video and record yourself signing beside it. Add captions, then share it with a class or keep it to yourself."
            )}
          </p>
          <ol className="tm-hero__steps">
            {steps.map((s) => (
              <li key={s.text}>
                <span className="tm-hero__step-icon" aria-hidden="true">
                  {s.icon}
                </span>
                {s.text}
              </li>
            ))}
          </ol>
          <div className="tm-hero__actions">
            <Button type="primary" size="large" icon={<PlusOutlined />} onClick={() => navigate("/video-subtitles/designer")}>
              {t("subtitles.library.createFirst", "Make your first recording")}
            </Button>
            <Button size="large" icon={<CompassOutlined />} onClick={() => navigate("/video-subtitles/library")}>
              {t("subtitles.library.emptyBrowse", "Find videos to watch")}
            </Button>
          </div>
        </div>
        <SignedVideoPicture image={picture} />
      </section>
      <VideosToWatch />
    </>
  );
}

/** "Shared with me" with nothing shared yet: where shared videos come from, and what to do now. */
export function SharedEmpty() {
  const { t } = useTranslation();
  return (
    <>
      <div className="tm-learner-note">
        <span className="tm-learner-note__icon" aria-hidden="true">
          <PlayCircleFilled />
        </span>
        <p className="tm-learner-note__text">
          <strong>{t("subtitles.library.sharedEmptyTitle", "Nothing shared with you yet.")}</strong>{" "}
          {t("subtitles.library.sharedEmptyText", "When a teacher or a friend shares a video with you, it shows up here.")}
        </p>
        <Link to="/classrooms/find" className="tm-learner-note__link">
          {t("subtitles.library.sharedEmptyAction", "Find a class")}
        </Link>
      </div>
      <VideosToWatch />
    </>
  );
}

/**
 * A search that found nothing: say so plainly, offer the way back (and, in the public library, to
 * make the missing video), then a few videos to try instead.
 */
export function NoMatch({ search, onClear, mine = false }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <>
      <section className="tm-nomatch" role="status">
        <span className="tm-nomatch__icon" aria-hidden="true">
          <SearchOutlined />
        </span>
        <h2 className="tm-nomatch__title">{t("subtitles.library.noMatch", "Nothing matches “{{search}}”.", { search })}</h2>
        <p className="tm-nomatch__text">
          {t("subtitles.library.noMatchHelp", "Search looks at video titles. Try a shorter word, or check the spelling.")}
        </p>
        <div className="tm-hero__actions">
          <Button type="primary" size="large" onClick={onClear}>
            {mine ? t("subtitles.library.showAllMine", "Show all my videos") : t("subtitles.library.showAll", "Show all videos")}
          </Button>
          {!mine && (
            <Button size="large" icon={<PlusOutlined />} onClick={() => navigate("/video-subtitles/designer")}>
              {t("subtitles.library.makeIt", "Make a video about it")}
            </Button>
          )}
        </div>
      </section>
      {!mine && <VideosToWatch title={t("subtitles.library.tryThese", "Or try one of these")} />}
    </>
  );
}

/** The public library with no public videos at all (a new site): invite the first one. */
export function PublicEmpty() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <section className="tm-nomatch" role="status">
      <span className="tm-nomatch__icon" aria-hidden="true">
        <VideoCameraAddOutlined />
      </span>
      <h2 className="tm-nomatch__title">{t("subtitles.library.emptyPublic2", "No public videos yet.")}</h2>
      <p className="tm-nomatch__text">
        {t("subtitles.library.emptyPublicHelp", "Be the first: make a video, then set it to public so everyone can watch it.")}
      </p>
      <div className="tm-hero__actions">
        <Button type="primary" size="large" icon={<PlusOutlined />} onClick={() => navigate("/video-subtitles/designer")}>
          {t("subtitles.library.new", "Make a video")}
        </Button>
      </div>
    </section>
  );
}

VideosToWatch.propTypes = { title: PropTypes.string };
NoMatch.propTypes = { search: PropTypes.string.isRequired, onClear: PropTypes.func.isRequired, mine: PropTypes.bool };
