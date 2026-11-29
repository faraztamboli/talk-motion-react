import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Breadcrumb, Button, Input, Pagination, Skeleton, Tag, Typography, message } from "antd";
import { ClockCircleOutlined, InfoCircleOutlined, PlayCircleOutlined, SearchOutlined, UserAddOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import MetaDecorator from "../../components/MetaDecorator";
import { rpcErrorMessage } from "../../api/rpc";
import { useBrowseClassroomsQuery, useRequestToJoinMutation } from "./teachApi";
import { LoadError, RoleTag, ServerUpdateNotice, TeachPage, useDebounced } from "./components";
import { CoverMosaic, SignedVideoPicture, SignerChip, mediaSummary } from "./pictures";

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
  const [messageApi, contextHolder] = message.useMessage();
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
    { icon: <PlayCircleOutlined />, text: t("teach.find.step3", "Watch with a signer") },
  ];
  return (
    <section className="tm-hero" aria-labelledby="tm-find-title">
      <div className="tm-hero__text">
        <SignerChip label={t("teach.find.badge", "Every lesson comes with an ASL signer")} />
        <h1 id="tm-find-title" className="tm-hero__title">
          {t("teach.find.heroTitle", "Learn by watching. See every lesson in sign.")}
        </h1>
        <p className="tm-hero__lead">
          {t(
            "teach.find.heroLead",
            "Pick a class and ask to join. Your teacher lets you in. Videos play with an ASL signer next to them and captions underneath."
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

function ClassCard({ classroom }) {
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
  const search = useDebounced(text.trim());
  const { data, error, isLoading, isFetching, refetch } = useBrowseClassroomsQuery({
    search,
    offset: (page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  });
  const rows = data?.rows || [];
  const heroImage = rows.find((c) => c.coverImages?.length)?.coverImages[0] || null;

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
      {error ? (
        <LoadError error={error} onRetry={refetch} />
      ) : isLoading ? (
        <Skeleton active paragraph={{ rows: 4 }} />
      ) : rows.length === 0 ? (
        <Typography.Paragraph className="tm-teach-muted">
          {search
            ? t("teach.find.noMatch", "No classrooms match “{{search}}”.", { search })
            : t("teach.find.none", "There are no open classrooms right now.")}
        </Typography.Paragraph>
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
