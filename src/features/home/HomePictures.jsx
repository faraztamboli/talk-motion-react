import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Typography } from "antd";
import { ArrowRightOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useListRecordingsQuery } from "../videoSubtitles/recordingsApi";
import { useListCoursesQuery, useListMyClassroomsQuery } from "../teach/teachApi";
import { ClassroomCard } from "../teach/ClassroomsPage";
import { CourseCard } from "../teach/CoursesPage";
import VideoTiles from "../videoSubtitles/library/VideoTiles";
import { RoleTag } from "../teach/components";
import { CoverMosaic, SignerChip, coverColor, mediaSummary } from "../teach/pictures";
import { OpenClasses, StartPaths } from "../teach/EmptyStates";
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
 * Without a class, the two ways in (learn or teach) as picture cards, like the empty My classrooms
 * page. Nothing while loading or when the server can't say, so the page never shows a wrong banner.
 */
export function ContinueBanner() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, error, isLoading } = useListMyClassroomsQuery(CLASSROOMS);
  if (isLoading || error || !data) return null;
  const classroom = data.rows?.[0];

  if (!classroom) {
    return (
      <div className="tm-home-start">
        <StartPaths lead={t("home.continue.startLead", "Start with a class. Which one sounds like you?")} />
      </div>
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

/** For someone in no classroom: classes open to join, at the end of Home. Nothing otherwise. */
export function OpenClassesForNewcomers() {
  const { t } = useTranslation();
  const { data, error, isLoading } = useListMyClassroomsQuery(CLASSROOMS);
  if (isLoading || error || !data || data.rows?.length) return null;
  return <OpenClasses title={t("teach.empty.openTitle", "Classes open to join")} />;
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
  const { data, error } = useListRecordingsQuery(VIDEOS);
  const videos = data?.rows || [];
  if (error || videos.length === 0) return null;
  return (
    <section>
      <SectionHead title={t("home.videos", "Your videos")} to="/video-subtitles/mylibrary" more={t("home.seeAll", "See all")} />
      <VideoTiles videos={videos} className="tm-home-videos" />
    </section>
  );
}
