import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Typography } from "antd";
import { ArrowRightOutlined, SearchOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import useNavState from "../../hooks/useNavState";
import { useListRecordingsQuery } from "../videoSubtitles/recordingsApi";
import { useListCoursesQuery, useListMyClassroomsQuery } from "../teach/teachApi";
import { ClassroomCard } from "../teach/ClassroomsPage";
import { CourseCard } from "../teach/CoursesPage";
import LessonThumb from "../teach/LessonThumb";
import { RoleTag } from "../teach/components";
import { CoverMosaic, SignedVideoPicture, SignerChip, coverColor, mediaSummary } from "../teach/pictures";
import "../teach/teach.css";

const CLASSROOMS = { limit: 4 };
const VIDEOS = { scope: "mine", search: "", page: 1, pageSize: 4 };

function SectionHead({ title, to, more }) {
  return (
    <div className="tm-home__row">
      <Typography.Title level={2} className="tm-home__section">
        {title}
      </Typography.Title>
      {to && <Link to={to}>{more}</Link>}
    </div>
  );
}

/**
 * The top of Home: the class the person is in, as a coloured picture banner with one button.
 * Without a class, an invite to find one, explained in a picture. Nothing while loading or when
 * the server can't say, so the page never shows a wrong banner.
 */
export function ContinueBanner() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, error, isLoading } = useListMyClassroomsQuery(CLASSROOMS);
  if (isLoading || error || !data) return null;
  const classroom = data.rows?.[0];

  if (!classroom) {
    return (
      <section className="tm-banner tm-home-continue" style={{ "--tm-banner": "#1d4ed8" }} aria-labelledby="tm-home-join">
        <div className="tm-banner__text">
          <SignerChip label={t("home.continue.badge", "Every lesson comes with an ASL signer")} />
          <Typography.Title level={2} id="tm-home-join" className="tm-banner__title">
            {t("home.continue.joinTitle", "Learn by watching, in sign")}
          </Typography.Title>
          <p className="tm-banner__desc">
            {t("home.continue.joinLead", "Join a class and every video plays with an ASL signer beside it and captions underneath.")}
          </p>
          <div className="tm-banner__actions">
            <Button size="large" icon={<SearchOutlined />} onClick={() => navigate("/classrooms/find")}>
              {t("home.continue.find", "Find a class")}
            </Button>
          </div>
        </div>
        <div className="tm-banner__side">
          <SignedVideoPicture image={null} />
        </div>
      </section>
    );
  }

  const summary = mediaSummary(t, classroom);
  const open = () => navigate(`/classroom/${classroom.id}`);
  return (
    <section className="tm-banner tm-home-continue" style={{ "--tm-banner": coverColor(classroom.id) }} aria-labelledby="tm-home-continue">
      <div className="tm-banner__text">
        <div className="tm-banner__chips">
          <RoleTag role={classroom.role} />
          {summary && <span className="tm-banner__chip">{summary}</span>}
          {classroom.signedCount > 0 && <SignerChip />}
        </div>
        <span className="tm-home-continue__eyebrow">{t("home.continue.eyebrow", "Continue in")}</span>
        <Typography.Title level={2} id="tm-home-continue" className="tm-banner__title">
          {classroom.name}
        </Typography.Title>
        {classroom.description && <p className="tm-banner__desc tm-home-continue__desc">{classroom.description}</p>}
        <div className="tm-banner__actions">
          <Button size="large" onClick={open}>
            {t("home.continue.open", "Open class")} <ArrowRightOutlined aria-hidden="true" />
          </Button>
        </div>
      </div>
      {classroom.coverImages.length > 0 && (
        <Link to={`/classroom/${classroom.id}`} className="tm-banner__side tm-home-continue__cover" tabIndex={-1} aria-hidden="true">
          <CoverMosaic images={classroom.coverImages} seed={classroom.id} name={classroom.name} className="tm-banner__cover" />
        </Link>
      )}
    </section>
  );
}

/** The person's other classrooms (the first one is in the banner). Nothing when there are none. */
export function YourClassrooms() {
  const { t } = useTranslation();
  const { data, error } = useListMyClassroomsQuery(CLASSROOMS);
  const rest = (data?.rows || []).slice(1, 4);
  if (error || rest.length === 0) return null;
  return (
    <section>
      <SectionHead title={t("home.classrooms", "Your other classrooms")} to="/classrooms" more={t("home.seeAll", "See all")} />
      <div className="tm-card-grid">
        {rest.map((c) => (
          <ClassroomCard key={c.id} classroom={c} />
        ))}
      </div>
    </section>
  );
}

/** Courses the person made or was given, as picture cards. Nothing when there are none. */
export function YourCourses() {
  const { t } = useTranslation();
  const { data, error } = useListCoursesQuery();
  const courses = [...(data?.mine || []), ...(data?.shared || [])].slice(0, 3);
  if (error || courses.length === 0) return null;
  return (
    <section>
      <SectionHead title={t("home.courses", "Your courses")} to="/courses" more={t("home.seeAll", "See all")} />
      <div className="tm-card-grid">
        {courses.map((c) => (
          <CourseCard key={c.id} course={c} />
        ))}
      </div>
    </section>
  );
}

/** The person's latest videos as thumbnails, with the signer badge. Nothing when they have none. */
export function YourVideos() {
  const { t } = useTranslation();
  const navState = useNavState();
  const { data, error } = useListRecordingsQuery(VIDEOS);
  const videos = data?.rows || [];
  if (error || videos.length === 0) return null;
  return (
    <section>
      <SectionHead title={t("home.videos", "Your videos")} to="/video-subtitles/mylibrary" more={t("home.seeAll", "See all")} />
      <ul className="tm-lesson-grid tm-home-videos">
        {videos.map((v) => {
          const link = `/video-subtitles/library/${v.id}`;
          const lesson = { type: "recording", thumbnailUrl: v.thumbnailUrl, signed: v.shotCount === null ? null : v.shotCount > 0 };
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
    </section>
  );
}
