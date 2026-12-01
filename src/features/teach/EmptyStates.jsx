/**
 * What My classrooms and My courses show before there is anything in them. The ways in (learn or
 * teach) are shown as pictures made from real classes' videos, with classes open to join right
 * underneath, so a new person sees what TalkMotion classes look like before doing anything.
 * The pictures are decorative: every one sits next to words that say the same thing.
 */
import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "antd";
import {
  BookOutlined,
  CheckCircleFilled,
  EditOutlined,
  PlayCircleFilled,
  PlusOutlined,
  SearchOutlined,
  TeamOutlined,
  UserAddOutlined,
  VideoCameraAddOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useBrowseClassroomsQuery } from "./teachApi";
import { ClassCard } from "./FindClassroomsPage";
import { CoverMosaic, SignedVideoPicture, SignerChip, coverColor } from "./pictures";

const OPEN_CLASSES = { limit: 6 };

/** Up to `n` distinct cover pictures, taking each class's first picture before any second ones. */
export function showcaseCovers(rows = [], n = 4) {
  const firsts = rows.map((c) => c.coverImages?.[0]).filter(Boolean);
  const rest = rows.flatMap((c) => (c.coverImages || []).slice(1));
  return [...new Set([...firsts, ...rest])].slice(0, n);
}

/** Classes anyone can ask to join. Empty while loading or when the server can't say. */
function useOpenClasses() {
  const { data, error } = useBrowseClassroomsQuery(OPEN_CLASSES);
  return error ? [] : data?.rows || [];
}

/** Numbered steps as small pills ("1 Find a class", "2 Ask to join", ...). */
function Steps({ steps }) {
  return (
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
  );
}

/** One way in: a big picture, who it is for, what happens, and one button. */
function PathCard({ id, tone, eyebrow, title, text, steps, picture, action }) {
  return (
    <section className={`tm-path tm-path--${tone}`} aria-labelledby={id}>
      <div className="tm-path__picture" aria-hidden="true">
        {picture}
      </div>
      <div className="tm-path__body">
        <span className="tm-path__eyebrow">{eyebrow}</span>
        <h2 id={id} className="tm-path__title">
          {title}
        </h2>
        <p className="tm-path__text">{text}</p>
        {steps && <Steps steps={steps} />}
        <div className="tm-path__action">{action}</div>
      </div>
    </section>
  );
}

/** Up to three classes open to join, with "Ask to join" on each. Nothing when there are none. */
export function OpenClasses({ title }) {
  const { t } = useTranslation();
  const rows = useOpenClasses().slice(0, 3);
  if (!rows.length) return null;
  return (
    <section className="tm-open" aria-labelledby="tm-open-title">
      <div className="tm-open__head">
        <h2 id="tm-open-title" className="tm-open__title">
          {title}
        </h2>
        <Link to="/classrooms/find" className="tm-open__more">
          {t("teach.empty.allClasses", "See all classes")}
        </Link>
      </div>
      <div className="tm-class-grid">
        {rows.map((c) => (
          <ClassCard key={c.id} classroom={c} />
        ))}
      </div>
    </section>
  );
}

/**
 * The two ways in, side by side: "I want to learn" (a cover made from real classes' videos) and
 * "I want to teach" (the signer-and-captions picture), each with three steps and one button.
 * Used by the empty My classrooms page and by Home for someone in no classroom.
 */
export function StartPaths({ lead }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const covers = showcaseCovers(useOpenClasses());
  return (
    <>
      {lead && <p className="tm-empty-lead">{lead}</p>}
      <div className="tm-paths">
        <PathCard
          id="tm-path-learn"
          tone="learn"
          eyebrow={t("teach.empty.learnEyebrow", "I want to learn")}
          title={t("teach.empty.learnTitle", "Join a class")}
          text={t(
            "teach.empty.learnText",
            "Pick a class and ask to join. When the teacher lets you in, you can watch its videos at your own pace."
          )}
          steps={[
            { icon: <SearchOutlined />, text: t("teach.find.step1", "Find a class") },
            { icon: <UserAddOutlined />, text: t("teach.find.step2", "Ask to join") },
            { icon: <PlayCircleFilled />, text: t("teach.find.step3", "Watch and learn") },
          ]}
          picture={
            <CoverMosaic images={covers} seed="learn" name="Classes" className="tm-path__cover">
              <span className="tm-cover__badge">
                <SignerChip label={t("teach.find.badge", "Sign-language classes")} />
              </span>
            </CoverMosaic>
          }
          action={
            <Button type="primary" size="large" icon={<SearchOutlined />} onClick={() => navigate("/classrooms/find")}>
              {t("teach.empty.learnAction", "Find a class to join")}
            </Button>
          }
        />
        <PathCard
          id="tm-path-teach"
          tone="teach"
          eyebrow={t("teach.empty.teachEyebrow", "I want to teach")}
          title={t("teach.empty.teachTitle", "Start a classroom")}
          text={t(
            "teach.empty.teachText",
            "Give your class a name, add your videos, and let your students in. It takes about a minute."
          )}
          steps={[
            { icon: <EditOutlined />, text: t("teach.empty.teachStep1", "Name it") },
            { icon: <VideoCameraAddOutlined />, text: t("teach.empty.teachStep2", "Add videos") },
            { icon: <TeamOutlined />, text: t("teach.empty.teachStep3", "Let students in") },
          ]}
          picture={<SignedVideoPicture image={covers[1] || covers[0] || null} />}
          action={
            <Button type="primary" size="large" icon={<PlusOutlined />} onClick={() => navigate("/classrooms/new")}>
              {t("teach.classrooms.emptyStart", "Start my own classroom")}
            </Button>
          }
        />
      </div>
    </>
  );
}

/** My classrooms, for someone in no classroom yet. */
export function ClassroomsEmpty() {
  const { t } = useTranslation();
  return (
    <>
      <StartPaths lead={t("teach.classrooms.emptyLead2", "You're not in any classrooms yet. Which one sounds like you?")} />
      <OpenClasses title={t("teach.empty.openTitle", "Classes open to join")} />
    </>
  );
}

/** What a course looks like: a title, then numbered lessons, shared with a class. Decorative. */
export function CoursePicture({ images = [] }) {
  const { t } = useTranslation();
  const lessons = [0, 1, 2];
  return (
    <div className="tm-course-pic" aria-hidden="true">
      <div className="tm-course-pic__card">
        <div className="tm-course-pic__head">
          <span className="tm-course-pic__icon">
            <BookOutlined />
          </span>
          <span className="tm-course-pic__name">{t("teach.empty.picCourse", "My first course")}</span>
          <span className="tm-course-pic__count">{t("teach.courses.videos", "{{count}} videos", { count: 3 })}</span>
        </div>
        <ol className="tm-course-pic__lessons">
          {lessons.map((i) => (
            <li key={i} className={`tm-course-pic__lesson${i === 0 ? " is-done" : ""}`}>
              <span className="tm-course-pic__num">{i === 0 ? <CheckCircleFilled /> : i + 1}</span>
              <span className="tm-course-pic__thumb" style={{ background: coverColor(`lesson-${i}`) }}>
                {images[i] && <img src={images[i]} alt="" loading="lazy" />}
                <PlayCircleFilled className="tm-course-pic__play" />
              </span>
              <span className="tm-course-pic__lines">
                <span className="tm-course-pic__line" />
                <span className="tm-course-pic__line tm-course-pic__line--short" />
              </span>
            </li>
          ))}
        </ol>
      </div>
      <span className="tm-course-pic__shared">
        <TeamOutlined /> {t("teach.empty.picShared", "Shared with your class")}
      </span>
    </div>
  );
}

/** My courses, for someone with no course yet. */
export function CoursesEmpty({ onCreate }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const covers = showcaseCovers(useOpenClasses(), 3);
  return (
    <>
      <section className="tm-hero tm-hero--inline" aria-labelledby="tm-courses-empty-title">
        <div className="tm-hero__text">
          <span className="tm-pill">
            <BookOutlined aria-hidden="true" /> {t("teach.empty.coursesBadge", "For teachers")}
          </span>
          <h2 id="tm-courses-empty-title" className="tm-hero__title">
            {t("teach.empty.coursesTitle", "Put your lessons in order.")}
          </h2>
          <p className="tm-hero__lead">
            {t(
              "teach.empty.coursesLead",
              "A course is a set of videos, one after another. Share it with a classroom and every student gets the same lessons."
            )}
          </p>
          <Steps
            steps={[
              { icon: <EditOutlined />, text: t("teach.empty.courseStep1", "Name it") },
              { icon: <VideoCameraAddOutlined />, text: t("teach.empty.courseStep2", "Add videos in order") },
              { icon: <TeamOutlined />, text: t("teach.empty.courseStep3", "Share with a class") },
            ]}
          />
          <div className="tm-hero__actions">
            <Button type="primary" size="large" icon={<PlusOutlined />} onClick={onCreate}>
              {t("teach.courses.emptyNew", "Make my first course")}
            </Button>
            <Button size="large" icon={<VideoCameraAddOutlined />} onClick={() => navigate("/video-subtitles/designer")}>
              {t("teach.courses.emptyVideo", "Make a video first")}
            </Button>
          </div>
        </div>
        <CoursePicture images={covers} />
      </section>
      <div className="tm-learner-note">
        <span className="tm-learner-note__icon" aria-hidden="true">
          <PlayCircleFilled />
        </span>
        <p className="tm-learner-note__text">
          <strong>{t("teach.empty.learnerTitle", "Here to learn?")}</strong>{" "}
          {t("teach.empty.learnerText", "When you join a class, the courses your teacher shares with it show up here.")}
        </p>
        <Link to="/classrooms/find" className="tm-learner-note__link">
          {t("teach.empty.learnerAction", "Find a class")}
        </Link>
      </div>
      <OpenClasses title={t("teach.empty.openTitle", "Classes open to join")} />
    </>
  );
}
