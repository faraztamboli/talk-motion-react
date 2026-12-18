import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import {
  Alert,
  Breadcrumb,
  Button,
  Drawer,
  Form,
  Input,
  List,
  Segmented,
  Skeleton,
  Tag,
  Typography,
} from "antd";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import AccessibleModal from "../../components/accessibility/AccessibleModal";
import {
  BookOutlined,
  CheckOutlined,
  CloseOutlined,
  CopyOutlined,
  GlobalOutlined,
  LockOutlined,
  SettingOutlined,
  ShareAltOutlined,
  UserAddOutlined,
  VideoCameraAddOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import useNavState from "../../hooks/useNavState";
import MetaDecorator from "../../components/MetaDecorator";
import ErrorBoundary from "../../components/ErrorBoundary";
import StartLessonButton from "../conversation/components/StartLessonButton";
import { rpcErrorMessage } from "../../api/rpc";
import {
  useAddClassroomMemberMutation,
  useAnswerRequestMutation,
  useArchiveClassroomMutation,
  useGetClassroomQuery,
  useListCoursesQuery,
  useRemoveClassroomMemberMutation,
  useRequestToJoinMutation,
  useSetWelcomeVideoMutation,
  useShareCourseMutation,
  useUnshareCourseMutation,
  useUpdateClassroomMutation,
  welcomeVideoReady,
} from "./teachApi";
import { useListRecordingsQuery } from "../videoSubtitles/recordingsApi";
import { isSigned } from "../videoSubtitles/library/VideoTiles";
import { CoverMosaic, SignerChip, WelcomeCard, coverColor, mediaSummary } from "./pictures";
import {
  BigChoice,
  LoadError,
  PeopleSearch,
  PersonAvatar,
  RoleTag,
  SectionTitle,
  ServerUpdateNotice,
  TeachPage,
} from "./components";
import { useNotices } from "../../components/accessibility/notices";

/** Whether `myRole` may remove a person with `role` (mirrors the server's rule). */
export function canRemove(myRole, role, isSelf) {
  if (role === "owner") return false;
  if (isSelf) return myRole === "teacher" || myRole === "student";
  if (role === "teacher") return myRole === "owner";
  if (role === "student") return myRole === "owner" || myRole === "teacher";
  return false;
}

const ROLE_WORD = { owner: "Runs this classroom", teacher: "Teacher", student: "Student" };

function PeopleList({ people, classroom, me, onRemove, busyId }) {
  const { t } = useTranslation();
  if (!people.length) return null;
  return (
    <List
      className="tm-list"
      dataSource={people}
      rowKey={(p) => `${p.role}-${p.userId}`}
      renderItem={(person) => {
        const isSelf = person.username === me;
        const removable = !isSelf && canRemove(classroom.role, person.role, false);
        return (
          <List.Item
            actions={
              removable
                ? [
                    <AccessibleConfirm
                      key="remove"
                      title={t("teach.people.removeConfirm", "Remove {{name}} from this classroom?", { name: person.name })}
                      okText={t("teach.people.remove", "Remove")}
                      cancelText={t("teach.cancel", "Cancel")}
                      okButtonProps={{ danger: true }}
                      onConfirm={() => onRemove(person)}
                    >
                      <Button loading={busyId === person.userId}>{t("teach.people.remove", "Remove")}</Button>
                    </AccessibleConfirm>,
                  ]
                : []
            }
          >
            <List.Item.Meta
              avatar={<PersonAvatar person={person} />}
              title={
                <>
                  {person.name} {isSelf && <Tag bordered={false}>{t("teach.people.you", "You")}</Tag>}
                </>
              }
              description={t(`teach.people.role.${person.role}`, ROLE_WORD[person.role] || "")}
            />
          </List.Item>
        );
      }}
    />
  );
}

function RequestsList({ classroom }) {
  const { t } = useTranslation();
  const [answer] = useAnswerRequestMutation();
  const [busy, setBusy] = useState(null);
  const [messageApi, contextHolder] = useNotices();

  const respond = async (person, approve) => {
    setBusy(`${person.requestId}-${approve}`);
    try {
      await answer({ requestId: person.requestId, role: person.role, approve, classroomId: classroom.id }).unwrap();
      messageApi.success(
        approve
          ? t("teach.requests.approved", "{{name}} is in.", { name: person.name })
          : t("teach.requests.declined", "Request from {{name}} declined.", { name: person.name })
      );
    } catch (err) {
      messageApi.error(rpcErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  if (!classroom.requests.length) return null;
  return (
    <>
      {contextHolder}
      <SectionTitle>{t("teach.requests.title", "Asking to join ({{count}})", { count: classroom.requests.length })}</SectionTitle>
      <List
        className="tm-list"
        dataSource={classroom.requests}
        rowKey={(p) => `${p.role}-${p.requestId}`}
        renderItem={(person) => (
          <List.Item
            actions={[
              <Button
                key="yes"
                type="primary"
                icon={<CheckOutlined />}
                loading={busy === `${person.requestId}-true`}
                onClick={() => respond(person, true)}
              >
                {t("teach.requests.letIn", "Let in")}
              </Button>,
              <Button
                key="no"
                icon={<CloseOutlined />}
                loading={busy === `${person.requestId}-false`}
                onClick={() => respond(person, false)}
              >
                {t("teach.requests.decline", "Decline")}
              </Button>,
            ]}
          >
            <List.Item.Meta
              avatar={<PersonAvatar person={person} />}
              title={person.name}
              description={
                person.role === "teacher"
                  ? t("teach.requests.asTeacher", "Wants to help teach")
                  : t("teach.requests.asStudent", "Wants to join as a student")
              }
            />
          </List.Item>
        )}
      />
    </>
  );
}

function AddPeopleModal({ classroom, open, onClose }) {
  const { t } = useTranslation();
  const [addAs, setAddAs] = useState("student");
  const [added, setAdded] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [addMember] = useAddClassroomMemberMutation();
  const [messageApi, contextHolder] = useNotices();
  const memberIds = classroom.people.map((p) => p.userId);
  const link = `${window.location.origin}/classroom/${classroom.id}`;

  const add = async (person) => {
    setBusyId(person.userId);
    try {
      await addMember({ classroomId: classroom.id, userId: person.userId, role: addAs }).unwrap();
      setAdded((list) => [...list, person.userId]);
    } catch (err) {
      messageApi.error(rpcErrorMessage(err, t("teach.people.addFailed", "We couldn't add that person.")));
    } finally {
      setBusyId(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      messageApi.success(t("teach.people.linkCopied", "Link copied. Send it to the people you want in your class."));
    } catch {
      messageApi.info(link);
    }
  };

  return (
    <AccessibleModal
      open={open}
      onCancel={onClose}
      title={t("teach.people.addTitle", "Add people to {{name}}", { name: classroom.name })}
      footer={
        <Button type="primary" size="large" onClick={onClose}>
          {t("teach.done", "Done")}
        </Button>
      }
      destroyOnClose
      width={600}
    >
      {contextHolder}
      {classroom.can.add_teacher && (
        <div className="tm-teach-block">
          <Typography.Text strong>{t("teach.new.addAs", "Add them as")} </Typography.Text>
          <Segmented
            value={addAs}
            onChange={setAddAs}
            options={[
              { value: "student", label: t("teach.people.asStudent", "Students") },
              { value: "teacher", label: t("teach.people.asTeacher", "Teachers") },
            ]}
          />
        </div>
      )}
      <PeopleSearch
        doneIds={[...added, ...memberIds]}
        renderAction={(person) => (
          <Button type="primary" loading={busyId === person.userId} onClick={() => add(person)}>
            {t("teach.people.add", "Add")}
          </Button>
        )}
      />
      {classroom.isPublic && (
        <div className="tm-teach-block tm-gap-lg">
          <Typography.Text strong>{t("teach.people.orLink", "Or send them this link")}</Typography.Text>
          <Typography.Paragraph type="secondary" className="tm-tight">
            {t("teach.people.linkHelp", "They'll see your classroom and can ask to join. You'll let them in.")}
          </Typography.Paragraph>
          <Input.Group compact className="tm-copy-row">
            <Input readOnly value={link} aria-label={t("teach.people.linkLabel", "Classroom link")} />
            <Button icon={<CopyOutlined />} onClick={copy}>
              {t("teach.people.copy", "Copy")}
            </Button>
          </Input.Group>
        </div>
      )}
    </AccessibleModal>
  );
}

function ShareCourseModal({ classroom, open, onClose }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isLoading } = useListCoursesQuery(undefined, { skip: !open });
  const [share] = useShareCourseMutation();
  const [busy, setBusy] = useState(null);
  const [messageApi, contextHolder] = useNotices();
  const sharedIds = classroom.courses.map((c) => c.id);
  const mine = data?.mine || [];

  const doShare = async (course) => {
    setBusy(course.id);
    try {
      await share({ courseId: course.id, type: "classroom", id: classroom.id, canEdit: false }).unwrap();
      messageApi.success(t("teach.share.done", "Everyone in {{name}} can now open “{{course}}”.", { name: classroom.name, course: course.name }));
    } catch (err) {
      messageApi.error(rpcErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <AccessibleModal
      open={open}
      onCancel={onClose}
      title={t("teach.share.title", "Share a course with {{name}}", { name: classroom.name })}
      footer={
        <Button type="primary" size="large" onClick={onClose}>
          {t("teach.done", "Done")}
        </Button>
      }
      destroyOnClose
      width={600}
    >
      {contextHolder}
      {isLoading ? (
        <Skeleton active />
      ) : mine.length === 0 ? (
        <Alert
          type="info"
          showIcon
          message={t("teach.share.noCourses", "You haven't made a course yet.")}
          description={t("teach.share.noCoursesHelp", "A course is a set of videos in order. Make one, then share it here.")}
          action={
            <Button type="primary" onClick={() => navigate("/courses?new=1")}>
              {t("teach.share.makeCourse", "Make a course")}
            </Button>
          }
        />
      ) : (
        <List
          className="tm-list"
          dataSource={mine}
          rowKey="id"
          renderItem={(course) => (
            <List.Item
              actions={[
                sharedIds.includes(course.id) ? (
                  <Tag key="done" color="success" icon={<CheckOutlined />}>
                    {t("teach.share.shared", "Shared")}
                  </Tag>
                ) : (
                  <Button key="share" type="primary" loading={busy === course.id} onClick={() => doShare(course)}>
                    {t("teach.share.share", "Share")}
                  </Button>
                ),
              ]}
            >
              <List.Item.Meta
                avatar={<span className="tm-lesson-icon"><BookOutlined /></span>}
                title={course.name}
                description={t("teach.courses.videos", "{{count}} videos", { count: course.lessonCount, defaultValue_one: "{{count}} video" })}
              />
            </List.Item>
          )}
        />
      )}
    </AccessibleModal>
  );
}

function SettingsDrawer({ classroom, open, onClose }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [isPublic, setIsPublic] = useState(classroom.isPublic);
  const [error, setError] = useState(null);
  const [update, { isLoading: saving }] = useUpdateClassroomMutation();
  const [archive, { isLoading: deleting }] = useArchiveClassroomMutation();
  const [messageApi, contextHolder] = useNotices();

  const save = async () => {
    setError(null);
    let values;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    try {
      await update({ id: classroom.id, name: values.name.trim(), description: values.description || "", isPublic }).unwrap();
      messageApi.success(t("teach.settings.saved", "Saved."));
      onClose();
    } catch (err) {
      setError(rpcErrorMessage(err, t("teach.settings.saveFailed", "We couldn't save your changes.")));
    }
  };

  const remove = async () => {
    try {
      await archive(classroom.id).unwrap();
      navigate("/classrooms", { replace: true });
    } catch (err) {
      setError(rpcErrorMessage(err));
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={520}
      title={t("teach.settings.title", "Classroom settings")}
      destroyOnClose
      extra={
        <Button type="primary" loading={saving} onClick={save}>
          {t("teach.save", "Save")}
        </Button>
      }
    >
      {contextHolder}
      <Form
        form={form}
        layout="vertical"
        size="large"
        requiredMark={false}
        initialValues={{ name: classroom.name, description: classroom.description }}
      >
        <Form.Item
          name="name"
          label={t("teach.settings.name", "Name")}
          rules={[{ required: true, whitespace: true, message: t("teach.new.nameRequired", "Please type a name.") }, { max: 100 }]}
        >
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item name="description" label={t("teach.settings.description", "What people learn here")}>
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} maxLength={2000} />
        </Form.Item>
      </Form>
      <Typography.Text strong>{t("teach.new.whoLabel", "Who can join?")}</Typography.Text>
      <div className="tm-choices tm-gap-sm" role="radiogroup">
        <BigChoice
          name="who-settings"
          value={false}
          selected={!isPublic}
          onSelect={() => setIsPublic(false)}
          icon={<LockOutlined />}
          title={t("teach.new.private", "Only people I add")}
        />
        <BigChoice
          name="who-settings"
          value
          selected={isPublic}
          onSelect={() => setIsPublic(true)}
          icon={<GlobalOutlined />}
          title={t("teach.new.public", "Anyone can find it and ask to join")}
        />
      </div>
      {error && <Alert type="error" showIcon message={error} className="tm-gap-md" />}
      <div className="tm-danger-zone">
        <Typography.Text strong>{t("teach.settings.deleteTitle", "Delete this classroom")}</Typography.Text>
        <Typography.Paragraph type="secondary">
          {t("teach.settings.deleteHelp", "Nobody will be able to open it any more. Courses and videos are not deleted.")}
        </Typography.Paragraph>
        <AccessibleConfirm
          title={t("teach.settings.deleteConfirm", "Delete “{{name}}”?", { name: classroom.name })}
          okText={t("teach.settings.delete", "Delete classroom")}
          cancelText={t("teach.cancel", "Cancel")}
          okButtonProps={{ danger: true, loading: deleting }}
          onConfirm={remove}
        >
          <Button danger>{t("teach.settings.delete", "Delete classroom")}</Button>
        </AccessibleConfirm>
      </div>
    </Drawer>
  );
}

/** For someone who isn't in the classroom: ask to join, shown inside the banner. */
function JoinPanel({ classroom }) {
  const { t } = useTranslation();
  const [requestToJoin, { isLoading }] = useRequestToJoinMutation();
  const [error, setError] = useState(null);
  const ask = async (role) => {
    setError(null);
    try {
      await requestToJoin({ classroomId: classroom.id, role }).unwrap();
    } catch (err) {
      setError(rpcErrorMessage(err));
    }
  };
  if (classroom.pending) {
    return (
      <div className="tm-banner__note" role="status">
        <CheckOutlined aria-hidden="true" /> <strong>{t("teach.join.sent", "Your request has been sent.")}</strong>{" "}
        {t("teach.join.sentHelp", "The teacher will let you in. This classroom will then appear in your Classrooms.")}
      </div>
    );
  }
  return (
    <>
      <p className="tm-banner__note">
        {t("teach.join.lead", "You're not in this classroom yet. Ask to join and the teacher will let you in.")}
      </p>
      <div className="tm-banner__actions">
        <Button size="large" type="primary" icon={<UserAddOutlined />} loading={isLoading} onClick={() => ask("student")}>
          {t("teach.join.ask", "Ask to join")}
        </Button>
        <Button size="large" onClick={() => ask("teacher")} disabled={isLoading}>
          {t("teach.join.askTeacher", "I'd like to help teach")}
        </Button>
      </div>
      {error && <Alert type="error" showIcon message={error} />}
    </>
  );
}

/** Pick one of your own videos as the classroom's welcome video, or remove it. */
function WelcomeVideoModal({ classroom, open, onClose }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [setWelcome, { isLoading: saving }] = useSetWelcomeVideoMutation();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const { data, isFetching, error: loadError } = useListRecordingsQuery(
    { scope: "mine", search: "", page: 1, pageSize: 50 },
    { skip: !open }
  );
  // Videos with a signer first: a welcome in sign is the point.
  const rows = [...(data?.rows || [])].sort((a, b) => Number(isSigned(b) === true) - Number(isSigned(a) === true));

  const choose = async (recordingId) => {
    setError(null);
    setBusy(recordingId ?? "remove");
    try {
      await setWelcome({ classroomId: classroom.id, recordingId }).unwrap();
      onClose();
    } catch (err) {
      setError(rpcErrorMessage(err, t("teach.welcome.failed", "We couldn't save the welcome video.")));
    } finally {
      setBusy(null);
    }
  };

  return (
    <AccessibleModal
      open={open}
      onCancel={onClose}
      title={t("teach.welcome.pickTitle", "Choose a welcome video")}
      footer={
        <>
          {classroom.welcome && (
            <Button danger loading={saving && busy === "remove"} onClick={() => choose(null)}>
              {t("teach.welcome.remove", "Remove welcome video")}
            </Button>
          )}
          <Button type="primary" onClick={onClose}>
            {t("teach.done", "Done")}
          </Button>
        </>
      }
      destroyOnClose
      width={640}
    >
      <Typography.Paragraph className="tm-teach-help">
        {t("teach.welcome.pickHelp", "A short hello in sign: who you are and what the class will learn. Everyone sees it first, even before they join.")}
      </Typography.Paragraph>
      {error && <Alert type="error" showIcon message={error} className="tm-teach-block" />}
      {loadError ? (
        <Alert type="error" showIcon message={rpcErrorMessage(loadError)} />
      ) : isFetching && !data ? (
        <Skeleton active />
      ) : rows.length === 0 ? (
        <Alert
          type="info"
          showIcon
          message={t("teach.welcome.noVideos", "You haven't made a video yet.")}
          description={t("teach.welcome.noVideosHelp", "Record yourself signing a short hello, then come back and choose it.")}
          action={
            <Button type="primary" icon={<VideoCameraAddOutlined />} onClick={() => navigate("/video-subtitles/designer")}>
              {t("teach.welcome.make", "Make a video")}
            </Button>
          }
        />
      ) : (
        <List
          className="tm-list"
          dataSource={rows}
          rowKey="id"
          renderItem={(video) => {
            const current = classroom.welcome?.recordingId === video.id;
            return (
              <List.Item
                actions={[
                  current ? (
                    <Tag key="current" color="success" icon={<CheckOutlined />}>
                      {t("teach.welcome.current", "Chosen")}
                    </Tag>
                  ) : (
                    <Button key="use" type="primary" loading={busy === video.id} onClick={() => choose(video.id)}>
                      {t("teach.welcome.use", "Use this")}
                    </Button>
                  ),
                ]}
              >
                <List.Item.Meta
                  avatar={
                    video.thumbnailUrl ? (
                      <img src={video.thumbnailUrl} alt="" className="tm-video-pick__thumb" />
                    ) : (
                      <span className="tm-lesson-icon"><VideoCameraAddOutlined /></span>
                    )
                  }
                  title={video.title}
                  description={[
                    video.signedInVideo
                      ? t("teach.lesson.signedInVideo", "Signed in the video")
                      : isSigned(video) === true
                        ? t("teach.lesson.signerAddedShort", "Signer added")
                        : t("teach.lesson.noSigner", "No signer yet"),
                    video.isPublic ? t("teach.welcome.public", "Anyone can watch") : t("teach.welcome.onlyYou", "Only you can watch"),
                  ].join(" · ")}
                />
              </List.Item>
            );
          }}
        />
      )}
    </AccessibleModal>
  );
}

/** For teachers with no welcome video yet. */
function WelcomeInvite({ onClick }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="tm-welcome-invite" onClick={onClick}>
      <span className="tm-welcome-invite__icon" aria-hidden="true">
        <VideoCameraAddOutlined />
      </span>
      <strong>{t("teach.welcome.add", "Add a welcome video in ASL")}</strong>
      <span>{t("teach.welcome.addHelp", "Say hello in sign. People see it first, even before they join.")}</span>
    </button>
  );
}

/** The top of the classroom: its colour and pictures, name, what you can do, and the welcome video. */
function ClassroomBanner({ classroom, actions, onPickWelcome, navState }) {
  const { t } = useTranslation();
  const staff = classroom.role === "owner" || classroom.role === "teacher";
  const canWelcome = staff && classroom.can.welcome && welcomeVideoReady();
  const summary = mediaSummary(t, classroom);
  let side = null;
  if (classroom.welcome) {
    side = <WelcomeCard welcome={classroom.welcome} canChange={canWelcome} onChange={onPickWelcome} linkState={navState} />;
  } else if (canWelcome) {
    side = <WelcomeInvite onClick={onPickWelcome} />;
  } else if (classroom.coverImages.length) {
    side = <CoverMosaic images={classroom.coverImages} seed={classroom.id} name={classroom.name} className="tm-banner__cover" />;
  }
  return (
    <section className="tm-banner" style={{ "--tm-banner": coverColor(classroom.id) }}>
      <div className="tm-banner__text">
        <div className="tm-banner__chips">
          <RoleTag role={classroom.role} />
          {summary && <span className="tm-banner__chip">{summary}</span>}
          {classroom.signedCount > 0 && <SignerChip />}
        </div>
        <Typography.Title level={1} className="tm-banner__title">
          {classroom.name}
        </Typography.Title>
        {classroom.description && <p className="tm-banner__desc">{classroom.description}</p>}
        {actions && <div className="tm-banner__actions">{actions}</div>}
        {!classroom.role && <JoinPanel classroom={classroom} />}
      </div>
      {side && <div className="tm-banner__side">{side}</div>}
    </section>
  );
}

function CourseCard({ course, onOpen, extra, staff, navState }) {
  const { t } = useTranslation();
  const summary = mediaSummary(t, course);
  const link = `/courses/${course.id}`;
  return (
    <article className="tm-course-card">
      <Link to={link} state={navState} tabIndex={-1} aria-hidden="true" className="tm-course-card__media">
        <CoverMosaic images={course.coverImages} seed={`course-${course.id}`} name={course.name} />
      </Link>
      <div className="tm-course-card__body">
        <span className="tm-eyebrow">{t("teach.classroom.courseLabel", "Course")}{summary ? ` · ${summary}` : ""}</span>
        <Link to={link} state={navState} className="tm-course-card__title">
          {course.name}
        </Link>
        {course.description && <p className="tm-course-card__desc">{course.description}</p>}
        {staff && course.videoCount > 0 && course.signedCount !== null && (
          <div
            className="tm-progress"
            role="progressbar"
            aria-label={t("teach.progress.course", "Videos with a signer")}
            aria-valuemin={0}
            aria-valuemax={course.videoCount}
            aria-valuenow={course.signedCount}
          >
            <span style={{ width: `${Math.round((course.signedCount / course.videoCount) * 100)}%` }} />
          </div>
        )}
        <div className="tm-course-card__foot">
          <Button type="primary" onClick={onOpen}>
            {t("teach.classroom.openCourse", "Open")}
          </Button>
          {extra}
        </div>
      </div>
    </article>
  );
}

/** Teachers: how many of the class's videos have an ASL signer. */
function SigningProgress({ classroom }) {
  const { t } = useTranslation();
  if (!classroom.videoCount || classroom.signedCount === null) return null;
  const done = classroom.signedCount;
  const total = classroom.videoCount;
  return (
    <section className="tm-panel" aria-labelledby="tm-signing-progress">
      <div className="tm-panel__head">
        <div>
          <h2 id="tm-signing-progress" className="tm-panel__title">
            {t("teach.progress.title", "Signing progress")}
          </h2>
          <span className="tm-teach-muted">{t("teach.progress.onlyTeachers", "Only teachers see this.")}</span>
        </div>
        <span className="tm-panel__stat">
          {t("teach.progress.stat", "{{done}} of {{total}} videos have a signer", { done, total })}
        </span>
      </div>
      <div className="tm-progress tm-progress--lg" role="progressbar" aria-label={t("teach.progress.course", "Videos with a signer")} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <span style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </div>
      <span className="tm-teach-muted">
        {done === total
          ? t("teach.progress.all", "Every video has a signer. Your students can watch everything in sign.")
          : t("teach.progress.next", "Open a course and choose “Needs a signer” to see which videos are left.")}
      </span>
    </section>
  );
}

function StudentsEmpty({ staff, onAdd }) {
  const { t } = useTranslation();
  return (
    <div className="tm-empty-people">
      <span className="tm-empty-people__faces" aria-hidden="true">
        <span />
        <span />
        <span />
        <span className="tm-empty-people__plus">+</span>
      </span>
      <strong>{t("teach.classroom.noStudentsTitle", "No students yet")}</strong>
      <span className="tm-teach-muted">
        {staff
          ? t("teach.classroom.noStudentsLead", "Add students by username, or send them the class link so they can ask to join.")
          : t("teach.classroom.noStudents", "No other students yet.")}
      </span>
      {staff && (
        <Button type="primary" icon={<UserAddOutlined />} onClick={onAdd}>
          {t("teach.classroom.addStudents", "Add students")}
        </Button>
      )}
    </div>
  );
}

export default function ClassroomPage() {
  const navState = useNavState();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { classroomId } = useParams();
  const me = useSelector((state) => state.user?.username);
  const { data: classroom, error, isLoading, refetch } = useGetClassroomQuery(classroomId);
  const [removeMember] = useRemoveClassroomMemberMutation();
  const [unshare] = useUnshareCourseMutation();
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [settings, setSettings] = useState(false);
  const [pickingWelcome, setPickingWelcome] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [messageApi, contextHolder] = useNotices();

  const crumbs = (
    <Breadcrumb
      className="tm-teach-block"
      items={[{ title: <Link to="/classrooms">{t("teach.classrooms.title", "Classrooms")}</Link> }, { title: classroom?.name || "…" }]}
    />
  );

  if (isLoading) {
    return (
      <TeachPage>
        <Skeleton active paragraph={{ rows: 6 }} />
      </TeachPage>
    );
  }
  if (error || !classroom) {
    return (
      <TeachPage>
        {crumbs}
        <ServerUpdateNotice />
        <LoadError error={error} onRetry={refetch} fallback={t("teach.classroom.loadFailed", "We couldn't open this classroom.")} />
        <Button onClick={() => navigate("/classrooms")}>{t("teach.classroom.back", "Back to classrooms")}</Button>
      </TeachPage>
    );
  }

  const staff = classroom.role === "owner" || classroom.role === "teacher";
  const teachers = classroom.people.filter((p) => p.role === "owner" || p.role === "teacher");
  const students = classroom.people.filter((p) => p.role === "student");
  const myself = classroom.people.find((p) => p.username === me);

  const remove = async (person) => {
    setBusyId(person.userId);
    try {
      await removeMember({ classroomId: classroom.id, userId: person.userId, role: person.role }).unwrap();
      messageApi.success(t("teach.people.removed", "{{name}} was removed.", { name: person.name }));
    } catch (err) {
      messageApi.error(rpcErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const leave = async () => {
    try {
      await removeMember({ classroomId: classroom.id, userId: myself.userId, role: classroom.role }).unwrap();
      navigate("/classrooms", { replace: true });
    } catch (err) {
      messageApi.error(rpcErrorMessage(err));
    }
  };

  const stopSharing = async (course) => {
    try {
      await unshare({ courseId: course.id, type: "classroom", id: classroom.id }).unwrap();
    } catch (err) {
      messageApi.error(rpcErrorMessage(err));
    }
  };

  return (
    <TeachPage>
      <MetaDecorator title={`${classroom.name} - TalkMotion`} description={classroom.description || classroom.name} />
      {contextHolder}
      {crumbs}
      <ClassroomBanner
        classroom={classroom}
        navState={navState}
        onPickWelcome={() => setPickingWelcome(true)}
        actions={
          staff && (
            <>
              <Button size="large" type="primary" icon={<UserAddOutlined />} onClick={() => setAdding(true)}>
                {t("teach.classroom.addPeople", "Add people")}
              </Button>
              <StartLessonButton classroomName={classroom.name} />
              {classroom.can.edit && (
                <Button size="large" icon={<SettingOutlined />} onClick={() => setSettings(true)}>
                  {t("teach.classroom.settings", "Settings")}
                </Button>
              )}
            </>
          )
        }
      />


      {staff && (
        <ErrorBoundary compact>
          <RequestsList classroom={classroom} />
        </ErrorBoundary>
      )}

      {classroom.role && (
        <div className="tm-columns">
          <div className="tm-columns__main">
            <SectionTitle
              extra={
                staff && (
                  <Button icon={<ShareAltOutlined />} onClick={() => setSharing(true)}>
                    {t("teach.classroom.shareCourse", "Share a course")}
                  </Button>
                )
              }
            >
              {t("teach.classroom.courses", "Courses")}
            </SectionTitle>
            {classroom.courses.length === 0 ? (
              <Typography.Paragraph className="tm-teach-muted">
                {staff
                  ? t("teach.classroom.noCoursesStaff", "Share a course so your students have videos to learn from.")
                  : t("teach.classroom.noCourses", "Your teacher hasn't shared any courses yet.")}
              </Typography.Paragraph>
            ) : (
              <div className="tm-course-list">
                {classroom.courses.map((course) => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    staff={staff}
                    navState={navState}
                    onOpen={() => navigate(`/courses/${course.id}`, { state: navState })}
                    extra={
                      staff &&
                      course.owner === me && (
                        <AccessibleConfirm
                          title={t("teach.classroom.unshareConfirm", "Stop sharing “{{name}}” with this classroom?", { name: course.name })}
                          okText={t("teach.classroom.unshare", "Stop sharing")}
                          cancelText={t("teach.cancel", "Cancel")}
                          onConfirm={() => stopSharing(course)}
                        >
                          <Button>{t("teach.classroom.unshare", "Stop sharing")}</Button>
                        </AccessibleConfirm>
                      )
                    }
                  />
                ))}
              </div>
            )}
            {staff && <SigningProgress classroom={classroom} />}
          </div>

          <aside className="tm-columns__side">
            <section className="tm-panel">
              <h2 className="tm-panel__title">{t("teach.classroom.teachers", "Teachers")}</h2>
              <PeopleList people={teachers} classroom={classroom} me={me} onRemove={remove} busyId={busyId} />
            </section>

            <section className="tm-panel">
              <h2 className="tm-panel__title">{t("teach.classroom.students", "Students ({{count}})", { count: students.length })}</h2>
              {students.length === 0 ? (
                <StudentsEmpty staff={staff} onAdd={() => setAdding(true)} />
              ) : (
                <>
                  <PeopleList people={students} classroom={classroom} me={me} onRemove={remove} busyId={busyId} />
                  {staff && (
                    <Button block icon={<UserAddOutlined />} onClick={() => setAdding(true)}>
                      {t("teach.classroom.addStudents", "Add students")}
                    </Button>
                  )}
                </>
              )}
            </section>

            {myself && canRemove(classroom.role, classroom.role, true) && (
              <AccessibleConfirm
                title={t("teach.classroom.leaveConfirm", "Leave “{{name}}”?", { name: classroom.name })}
                description={t("teach.classroom.leaveHelp", "You'll need to ask again to come back.")}
                okText={t("teach.classroom.leave", "Leave classroom")}
                cancelText={t("teach.cancel", "Cancel")}
                okButtonProps={{ danger: true }}
                onConfirm={leave}
              >
                <Button danger type="text" className="tm-leave">
                  {t("teach.classroom.leave", "Leave classroom")}
                </Button>
              </AccessibleConfirm>
            )}
          </aside>
        </div>
      )}

      {staff && <AddPeopleModal classroom={classroom} open={adding} onClose={() => setAdding(false)} />}
      {staff && <ShareCourseModal classroom={classroom} open={sharing} onClose={() => setSharing(false)} />}
      {classroom.can.edit && settings && <SettingsDrawer classroom={classroom} open={settings} onClose={() => setSettings(false)} />}
      {staff && pickingWelcome && <WelcomeVideoModal classroom={classroom} open={pickingWelcome} onClose={() => setPickingWelcome(false)} />}
    </TeachPage>
  );
}
