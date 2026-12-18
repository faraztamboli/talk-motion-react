import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Modal, Segmented } from "antd";
import AccessibleDropdown from "../../components/accessibility/AccessibleDropdown";
import { CheckOutlined, DeleteOutlined, MoreOutlined, PlayCircleOutlined, VideoCameraOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import LessonThumb, { SignerFigure } from "./LessonThumb";
import { SectionTitle } from "./components";
import useNavState from "../../hooks/useNavState";
import confirmDialog from "../../components/accessibility/confirmDialog";

/** Where a lesson opens. */
export function lessonLink(lesson) {
  if (lesson.type === "model") return `/models/${lesson.contentId}`;
  return `/video-subtitles/library/${lesson.contentId}`;
}

/** "How lessons work", said once in pictures instead of in every video's description. */
export function HowItWorks() {
  const { t } = useTranslation();
  return (
    <ol className="tm-how" aria-label={t("teach.how.label", "How lessons work")}>
      <li className="tm-how__step">
        <span className="tm-how__icon tm-how__icon--video" aria-hidden="true">
          <VideoCameraOutlined />
        </span>
        <span>
          <strong>{t("teach.how.videoTitle", "A short video")}</strong>
          <span className="tm-how__text">{t("teach.how.videoText", "A video picked for this lesson.")}</span>
        </span>
      </li>
      <li className="tm-how__step">
        <span className="tm-how__icon tm-how__icon--signer" aria-hidden="true">
          <SignerFigure />
        </span>
        <span>
          <strong>{t("teach.how.signerTitle", "A teacher signs it")}</strong>
          <span className="tm-how__text">{t("teach.how.signerText", "An ASL signer is recorded right beside it.")}</span>
        </span>
      </li>
      <li className="tm-how__step">
        <span className="tm-how__icon tm-how__icon--watch" aria-hidden="true">
          <PlayCircleOutlined />
        </span>
        <span>
          <strong>{t("teach.how.watchTitle", "Watch both together")}</strong>
          <span className="tm-how__text">{t("teach.how.watchText", "Video, signer and captions, side by side.")}</span>
        </span>
      </li>
    </ol>
  );
}

function watchLabel(t, lesson) {
  return lesson.type === "model" ? t("teach.course.open", "Open") : t("teach.course.watch", "Watch");
}

/**
 * A course's videos as pictures: a "Start here" lesson, then a grid of thumbnails, each with a
 * signer badge once an ASL signer is recorded. Teachers can list only the videos still missing
 * a signer, and take a video out from its "more" menu.
 */
export default function CourseLessons({ lessons, canEdit, onTakeOut }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const navState = useNavState();
  const [modal, modalHolder] = Modal.useModal();
  const [filter, setFilter] = useState("all");

  const numbered = lessons.map((lesson, i) => ({ lesson, number: i + 1 }));
  const needsSigner = numbered.filter(({ lesson }) => lesson.type === "recording" && lesson.signed === false);
  const showFilter = canEdit && needsSigner.length > 0;
  const onlyMissing = showFilter && filter === "needs";
  const shown = onlyMissing ? needsSigner : numbered;
  const start = !onlyMissing && lessons.length > 1 ? lessons[0] : null;

  const confirmTakeOut = (lesson) =>
    confirmDialog(modal, {
      title: t("teach.course.removeConfirm", "Take “{{name}}” out of this course?", { name: lesson.title }),
      content: t("teach.course.removeHelp", "The video itself is not deleted."),
      okText: t("teach.course.remove", "Take out"),
      cancelText: t("teach.cancel", "Cancel"),
      onOk: () => onTakeOut(lesson),
    });

  return (
    <>
      {modalHolder}
      {lessons.some((l) => l.type === "recording") && <HowItWorks />}

      {start && (
        <section className="tm-start" aria-label={t("teach.course.startHere", "Start here")}>
          <Link to={lessonLink(start)} state={navState} className="tm-start__media" tabIndex={-1} aria-hidden="true">
            <LessonThumb lesson={start} number={1} large />
          </Link>
          <div className="tm-start__body">
            <span className="tm-eyebrow">{t("teach.course.startHere", "Start here")}</span>
            <h2 className="tm-start__title">{start.title}</h2>
            {start.description && <p className="tm-start__desc">{start.description}</p>}
            {start.signed === true && (
              <span className="tm-signed-pill">
                <CheckOutlined aria-hidden="true" />{" "}
                {start.signedInVideo
                  ? t("teach.lesson.signedInVideo", "Signed in the video")
                  : t("teach.lesson.signerAdded", "ASL signer added")}
              </span>
            )}
            <div>
              <Button size="large" type="primary" icon={<PlayCircleOutlined />} onClick={() => navigate(lessonLink(start), { state: navState })}>
                {watchLabel(t, start)}
              </Button>
            </div>
          </div>
        </section>
      )}

      <SectionTitle
        extra={
          showFilter && (
            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: t("teach.course.filterAll", "All · {{count}}", { count: lessons.length }) },
                { value: "needs", label: t("teach.course.filterNeeds", "Needs a signer · {{count}}", { count: needsSigner.length }) },
              ]}
            />
          )
        }
      >
        {t("teach.course.videosTitle", "Videos ({{count}})", { count: lessons.length })}
      </SectionTitle>

      <ul className="tm-lesson-grid">
        {shown.map(({ lesson, number }) => (
          <li key={lesson.id} className="tm-lesson-card">
            <Link to={lessonLink(lesson)} state={navState} className="tm-lesson-card__media" tabIndex={-1} aria-hidden="true">
              <LessonThumb lesson={lesson} number={number} showMissing={canEdit} />
            </Link>
            <div className="tm-lesson-card__body">
              <Link to={lessonLink(lesson)} state={navState} className="tm-lesson-card__title">
                {lesson.title}
              </Link>
              {lesson.description && <p className="tm-lesson-card__desc">{lesson.description}</p>}
              <div className="tm-lesson-card__foot">
                <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => navigate(lessonLink(lesson), { state: navState })}>
                  {watchLabel(t, lesson)}
                </Button>
                {canEdit && lesson.type === "recording" && lesson.signed === true && (
                  <span className="tm-lesson-status tm-lesson-status--ok">
                    {lesson.signedInVideo
                      ? t("teach.lesson.signedInVideo", "Signed in the video")
                      : t("teach.lesson.signerAddedShort", "Signer added")}
                  </span>
                )}
                {canEdit && lesson.type === "recording" && lesson.signed === false && (
                  <span className="tm-lesson-status tm-lesson-status--todo">{t("teach.lesson.needsSigner", "Needs a signer")}</span>
                )}
                {canEdit && (
                  <AccessibleDropdown
                    trigger={["click"]}
                    menu={{
                      items: [{ key: "remove", danger: true, icon: <DeleteOutlined />, label: t("teach.course.remove", "Take out") }],
                      onClick: () => confirmTakeOut(lesson),
                    }}
                  >
                    <Button
                      className="tm-lesson-card__more"
                      type="text"
                      icon={<MoreOutlined />}
                      aria-label={t("teach.course.lessonMore", "More options for {{name}}", { name: lesson.title })}
                    />
                  </AccessibleDropdown>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
