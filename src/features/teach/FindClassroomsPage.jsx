import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Breadcrumb, Button, Input, Pagination, Skeleton, Tag, Typography } from "antd";
import { ClockCircleOutlined, InfoCircleOutlined, PlayCircleOutlined, SearchOutlined, UserAddOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import MetaDecorator from "../../components/MetaDecorator";
import { rpcErrorMessage } from "../../api/rpc";
import { useBrowseClassroomsQuery, useRequestToJoinMutation } from "./teachApi";
import { LoadError, RoleTag, ServerUpdateNotice, TeachPage, useDebounced } from "./components";
import { CoverMosaic, SignedVideoPicture, SignerChip, mediaSummary } from "./pictures";
import { useNotices } from "../../components/accessibility/notices";

const PAGE_SIZE = 24;

/** The one action a person can take on a listed classroom. */
export function joinState(classroom) {
  if (classroom.role) return "member";
  if (classroom.pending) return "pending";
  return "can-ask";
}

function JoinButton({ classroom }) {
  const { t } = useTranslation();
  const [requestToJoin, { isLoading }] = useRequestToJoinMutation();
  const [messageApi, contextHolder] = useNotices();
  const state = joinState(classroom);

  const ask = async () => {
    try {
      await requestToJoin({ classroomId: classroom.id, role: "student" }).unwrap();
      messageApi.success(t("teach.join.sentShort", "Request sent to the teacher."));
    } catch (err) {
      messageApi.error(rpcErrorMessage(err));
    }
  };

  if (state === "member") return <RoleTag role={classroom.role} />;
  if (state === "pending")
    return (
      <Tag icon={<ClockCircleOutlined />} color="gold">
        {t("teach.join.waiting", "Waiting for the teacher")}
      </Tag>
    );
  return (
    <>
      {contextHolder}
      <Button type="primary" loading={isLoading} onClick={ask}>
        {t("teach.join.ask", "Ask to join")}
      </Button>
    </>
  );
}

/** What TalkMotion classes are, in one picture and three steps. */
function JoinHero({ image }) {
  const { t } = useTranslation();
  const steps = [
    { icon: <SearchOutlined />, text: t("teach.find.step1", "Find a class") },
    { icon: <UserAddOutlined />, text: t("teach.find.step2", "Ask to join") },
    { icon: <PlayCircleOutlined />, text: t("teach.find.step3", "Watch and learn") },
  ];
  return (
    <section className="tm-hero" aria-labelledby="tm-find-title">
      <div className="tm-hero__text">
        <SignerChip label={t("teach.find.badge", "Sign-language classes")} />
        <h1 id="tm-find-title" className="tm-hero__title">
          {t("teach.find.heroTitle", "Learn by watching, in sign.")}
        </h1>
        <p className="tm-hero__lead">
          {t(
            "teach.find.heroLead",
            "Pick a class and ask to join. Your teacher lets you in. Videos show an ASL signer and captions wherever the teacher has added them."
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
      </div>
      <SignedVideoPicture image={image} />
    </section>
  );
}

/** Topic chips, in the server's order. The server decides which classes are in which topic. */
export const TOPIC_LOOKS = {
  basics: { label: ["teach.find.topic.basics", "ASL basics"], dot: "#3B82F6" },
  families: { label: ["teach.find.topic.families", "Families"], dot: "#F97316" },
  stories: { label: ["teach.find.topic.stories", "Stories"], dot: "#F59E0B" },
  science: { label: ["teach.find.topic.science", "Science"], dot: "#10B981" },
  math: { label: ["teach.find.topic.math", "Math"], dot: "#8B5CF6" },
  culture: { label: ["teach.find.topic.culture", "Deaf culture"], dot: "#EC4899" },
};

/** The chips worth showing: known topics that have classes, plus the picked one. Null hides the row. */
export function visibleTopics(topics, picked) {
  if (!topics) return null;
  const shown = topics.filter((x) => TOPIC_LOOKS[x.key] && (x.count > 0 || x.key === picked));
  return shown.length >= 2 || picked ? shown : null;
}

function TopicChips({ topics, picked, onPick }) {
  const { t } = useTranslation();
  const chip = (key, label, dot, count) => (
    <button
      key={key || "all"}
      type="button"
      className={`tm-chip${picked === key ? " tm-chip--on" : ""}`}
      aria-pressed={picked === key}
      aria-label={
        count === undefined
          ? undefined
          : t("teach.find.topicCount", "{{topic}}, {{count}} classes", { topic: label, count, defaultValue_one: "{{topic}}, {{count}} class" })
      }
      onClick={() => onPick(key)}
    >
      <span className="tm-chip__dot" style={{ background: dot }} aria-hidden="true" />
      {label}
      {count !== undefined && <span className="tm-chip__count">{count}</span>}
    </button>
  );
  return (
    <div className="tm-chips tm-teach-block" role="group" aria-label={t("teach.find.topics", "Topics")}>
      {chip("", t("teach.find.topic.all", "All classes"), "#101828")}
      {topics.map((x) => chip(x.key, t(...TOPIC_LOOKS[x.key].label), TOPIC_LOOKS[x.key].dot, x.count))}
    </div>
  );
}

/** The first class cover in a list, or null. */
export function firstCover(rows) {
  return rows.find((c) => c.coverImages?.length)?.coverImages[0] || null;
}

export function ClassCard({ classroom }) {
  const { t } = useTranslation();
  const summary = mediaSummary(t, classroom);
  const link = `/classroom/${classroom.id}`;
  return (
    <article className="tm-class-card">
      <Link to={link} tabIndex={-1} aria-hidden="true" className="tm-class-card__media">
        <CoverMosaic images={classroom.coverImages} seed={classroom.id} name={classroom.name}>
          {classroom.signedCount > 0 && (
            <span className="tm-cover__badge">
              <SignerChip />
            </span>
          )}
        </CoverMosaic>
      </Link>
      <div className="tm-class-card__body">
        <Link to={link} className="tm-class-card__title">
          {classroom.name}
        </Link>
        {classroom.description && <p className="tm-class-card__desc">{classroom.description}</p>}
        <div className="tm-class-card__meta">
          {summary && <span>{summary}</span>}
          {classroom.studentCount > 0 && (
            <span>{t("teach.card.students", "{{count}} students", { count: classroom.studentCount, defaultValue_one: "{{count}} student" })}</span>
          )}
          {classroom.owner && <span>{t("teach.find.by", "by {{name}}", { name: classroom.owner })}</span>}
        </div>
        <div className="tm-class-card__foot">
          <JoinButton classroom={classroom} />
          <Link to={link} className="tm-class-card__look">
            {t("teach.find.look", "Take a look")}
          </Link>
        </div>
      </div>
    </article>
  );
}

export default function FindClassroomsPage() {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [page, setPage] = useState(1);
  const [topic, setTopic] = useState("");
  const search = useDebounced(text.trim());
  const { data, error, isLoading, isFetching, refetch } = useBrowseClassroomsQuery({
    search,
    offset: (page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
    topic,
  });
  const rows = data?.rows || [];
  const topics = visibleTopics(data?.topics, topic);
  const pickTopic = (key) => {
    setTopic(key);
    setPage(1);
  };
  const topicName = topic && TOPIC_LOOKS[topic] ? t(...TOPIC_LOOKS[topic].label) : "";
  // The hero keeps the first cover it was shown (from the full list), so it doesn't change with chips or search.
  const cover = firstCover(rows);
  const [heroImage, setHeroImage] = useState(null);
  useEffect(() => {
    if (cover) setHeroImage((pinned) => pinned || cover);
  }, [cover]);

  return (
    <TeachPage>
      <MetaDecorator title={t("teach.find.metaTitle", "Join a classroom - TalkMotion")} description={t("teach.find.help", "Find a class, ask to join, and the teacher lets you in.")} />
      <Breadcrumb
        className="tm-teach-block"
        items={[{ title: <Link to="/classrooms">{t("teach.classrooms.title", "Classrooms")}</Link> }, { title: t("teach.find.title", "Join a classroom") }]}
      />
      <ServerUpdateNotice />
      <JoinHero image={heroImage} />

      <div className="tm-teach-section">
        <Typography.Title level={2} className="tm-teach-section__title">
          {t("teach.find.listTitle", "Find your class")}
        </Typography.Title>
        {data && <span className="tm-teach-muted">{t("teach.find.count", "{{count}} classes", { count: data.total, defaultValue_one: "{{count}} class" })}</span>}
      </div>
      <Input
        size="large"
        allowClear
        prefix={<SearchOutlined />}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setPage(1);
        }}
        placeholder={t("teach.find.search", "Search by class name or topic")}
        aria-label={t("teach.find.search", "Search by class name or topic")}
        className="tm-teach-block tm-search-lg"
      />
      {topics && <TopicChips topics={topics} picked={topic} onPick={pickTopic} />}
      {error ? (
        <LoadError error={error} onRetry={refetch} />
      ) : isLoading ? (
        <Skeleton active paragraph={{ rows: 4 }} />
      ) : rows.length === 0 ? (
        <div className="tm-empty-list">
          <Typography.Paragraph className="tm-teach-muted">
            {topicName && search
              ? t("teach.find.noMatchTopic", "No {{topic}} classes match “{{search}}”.", { topic: topicName, search })
              : topicName
              ? t("teach.find.noTopic", "No {{topic}} classes yet.", { topic: topicName })
              : search
              ? t("teach.find.noMatch", "No classrooms match “{{search}}”.", { search })
              : t("teach.find.none", "There are no open classrooms right now.")}
          </Typography.Paragraph>
          {topic && <Button onClick={() => pickTopic("")}>{t("teach.find.showAll", "Show all classes")}</Button>}
        </div>
      ) : (
        <>
          <div className="tm-class-grid" aria-busy={isFetching}>
            {rows.map((c) => (
              <ClassCard key={c.id} classroom={c} />
            ))}
          </div>
          {data.total > PAGE_SIZE && (
            <Pagination
              className="tm-teach-block tm-pager"
              current={page}
              pageSize={PAGE_SIZE}
              total={data.total}
              onChange={setPage}
              showSizeChanger={false}
            />
          )}
        </>
      )}
      <p className="tm-note">
        <InfoCircleOutlined aria-hidden="true" />{" "}
        {t("teach.find.private", "Can't find your class? Some classes are invite-only. Ask your teacher to add you by your username.")}
      </p>
    </TeachPage>
  );
}
