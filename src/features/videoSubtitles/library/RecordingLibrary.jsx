import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { Button, Empty, Input, Pagination, Result, Segmented, Skeleton, Typography } from "antd";
import { PlayCircleOutlined, PlusOutlined, SearchOutlined, VideoCameraAddOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import RecordingCard from "./RecordingCard";
import MyVideosEmpty, { SharedEmpty } from "./MyVideosEmpty";
import { useDeleteRecordingMutation, useListRecordingsQuery, useSetRecordingPrivacyMutation } from "../recordingsApi";
import { rpcErrorMessage } from "../../../api/rpc";
import ErrorBoundary from "../../../components/ErrorBoundary";
import { SignedVideoPicture, SignerChip } from "../../teach/pictures";
import "../../teach/teach.css";
import "../videoSubtitles.css";
import { useNotices } from "../../../components/accessibility/notices";

const PAGE_SIZE = 24;

/** Find videos: what these videos are, in one picture and three steps (like Join a classroom). */
function LibraryHero({ image }) {
  const { t } = useTranslation();
  const steps = [
    { icon: <SearchOutlined />, text: t("subtitles.library.step1", "Find a video") },
    { icon: <PlayCircleOutlined />, text: t("subtitles.library.step2", "Watch and learn") },
    { icon: <VideoCameraAddOutlined />, text: t("subtitles.library.step3", "Make your own") },
  ];
  return (
    <section className="tm-hero tm-lib-hero" aria-labelledby="tm-lib-title">
      <div className="tm-hero__text">
        <SignerChip label={t("subtitles.library.badge", "Sign-language video library")} />
        <h1 id="tm-lib-title" className="tm-hero__title">
          {t("subtitles.library.heroTitle", "Watch and learn, in sign.")}
        </h1>
        <p className="tm-hero__lead">
          {t(
            "subtitles.library.heroLead",
            "YouTube videos shared by teachers and the community. When someone has added an ASL signer or captions, they play right beside the video."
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

LibraryHero.propTypes = { image: PropTypes.string };

/**
 * A searchable, paginated grid of recordings.
 *   mode "public":   the public library
 *   mode "personal": My Videos, with "Made by me" (owner actions) and "Shared with me"
 */
export default function RecordingLibrary({ mode }) {
  const { t } = useTranslation();
  const [messageApi, contextHolder] = useNotices();
  const [scope, setScope] = useState(mode === "public" ? "public" : "mine");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState({}); // id -> "privacy" | "delete"
  const { data, error, isFetching, isLoading, refetch } = useListRecordingsQuery({ scope, search, page, pageSize: PAGE_SIZE });
  const [setPrivacy] = useSetRecordingPrivacyMutation();
  const [deleteRecording] = useDeleteRecordingMutation();
  const rows = data?.rows || [];
  const owner = scope === "mine";
  // The hero keeps the first picture it was shown, so it doesn't change with search or pages.
  const firstThumb = rows.find((r) => r.thumbnailUrl)?.thumbnailUrl || null;
  const [heroImage, setHeroImage] = useState(null);
  useEffect(() => {
    if (firstThumb) setHeroImage((pinned) => pinned || firstThumb);
  }, [firstThumb]);

  const withBusy = async (id, kind, fn) => {
    setBusy((b) => ({ ...b, [id]: kind }));
    try {
      await fn();
    } finally {
      setBusy((b) => {
        const next = { ...b };
        delete next[id];
        return next;
      });
    }
  };

  const onTogglePrivacy = (recording, isPublic) =>
    withBusy(recording.id, "privacy", async () => {
      const res = await setPrivacy({ id: recording.id, isPublic });
      if (res.error) messageApi.error(rpcErrorMessage(res.error));
      else messageApi.success(isPublic ? t("subtitles.library.nowPublic", "“{{title}}” is public now.", { title: recording.title }) : t("subtitles.library.nowPrivate", "“{{title}}” is private now.", { title: recording.title }));
    });

  const onDelete = (recording) =>
    withBusy(recording.id, "delete", async () => {
      const res = await deleteRecording(recording.id);
      if (res.error) messageApi.error(rpcErrorMessage(res.error, t("subtitles.library.deleteFailed", "The recording couldn't be deleted.")));
      else {
        messageApi.success(t("subtitles.library.deleted", "Recording deleted."));
        if (rows.length === 1 && page > 1) setPage(page - 1);
      }
    });

  const heading =
    mode === "public"
      ? { title: t("subtitles.library.publicTitle", "Video library"), intro: t("subtitles.library.publicIntro", "YouTube videos with sign-language interpretation and captions, shared by the community.") }
      : { title: t("subtitles.library.mineTitle", "My videos"), intro: t("subtitles.library.mineIntro", "Your sign-language recordings, and recordings shared with you.") };

  // My videos with nothing in it yet: the page is the picture-first invitation, without a search box.
  const emptyPersonal = mode !== "public" && !isLoading && !error && !rows.length && !search;
  const emptyMine = emptyPersonal && scope === "mine";

  let body;
  if (isLoading) {
    body = (
      <div className="tm-lib-grid">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} active className="tm-lib-skeleton" />
        ))}
      </div>
    );
  } else if (error) {
    body = (
      <Result
        status="warning"
        title={t("subtitles.library.loadFailed", "Recordings couldn't be loaded")}
        subTitle={rpcErrorMessage(error)}
        extra={
          <Button type="primary" onClick={refetch}>
            {t("subtitles.tryAgain", "Try again")}
          </Button>
        }
      />
    );
  } else if (emptyPersonal) {
    body = scope === "mine" ? <MyVideosEmpty /> : <SharedEmpty />;
  } else if (!rows.length) {
    body = (
      <Empty
        description={
          search
            ? t("subtitles.library.noMatch", "Nothing matches “{{search}}”.", { search })
            : scope === "mine"
            ? t("subtitles.library.emptyMine", "You haven't made a recording yet.")
            : scope === "shared"
            ? t("subtitles.library.emptyShared", "Nothing has been shared with you yet.")
            : t("subtitles.library.emptyPublic", "No public recordings yet.")
        }
      >
        {scope === "mine" && !search && (
          <Link to="/video-subtitles/designer">
            <Button type="primary" icon={<PlusOutlined />}>
              {t("subtitles.library.createFirst", "Make your first recording")}
            </Button>
          </Link>
        )}
      </Empty>
    );
  } else {
    body = (
      <>
        <div className={`tm-lib-grid ${isFetching ? "is-fetching" : ""}`} aria-busy={isFetching}>
          {rows.map((recording) => (
            <ErrorBoundary key={recording.id} compact>
              <RecordingCard recording={recording} ownerActions={owner} busy={busy[recording.id]} onTogglePrivacy={onTogglePrivacy} onDelete={onDelete} />
            </ErrorBoundary>
          ))}
        </div>
        {data.total > PAGE_SIZE && (
          <Pagination className="tm-lib-pagination" current={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} showSizeChanger={false} />
        )}
      </>
    );
  }

  return (
    <div className="tm-sub-page">
      {contextHolder}
      {mode === "public" ? (
        <>
          <LibraryHero image={heroImage} />
          <Typography.Title level={2} className="tm-lib-list-title">
            {t("subtitles.library.listTitle", "All videos")}
          </Typography.Title>
        </>
      ) : (
        <header className="tm-lib-header">
          <div>
            <Typography.Title level={2}>{heading.title}</Typography.Title>
            <Typography.Text type="secondary">{heading.intro}</Typography.Text>
          </div>
          {!emptyMine && (
            <Link to="/video-subtitles/designer">
              <Button type="primary" size="large" icon={<PlusOutlined />}>
                {t("subtitles.library.new", "Make a video")}
              </Button>
            </Link>
          )}
        </header>
      )}
      <div className="tm-lib-filters">
        {mode !== "public" && (
          <Segmented
            value={scope}
            onChange={(value) => {
              setScope(value);
              setPage(1);
            }}
            options={[
              { value: "mine", label: t("subtitles.library.madeByMe", "Made by me") },
              { value: "shared", label: t("subtitles.library.shared", "Shared with me") },
            ]}
          />
        )}
        {!emptyPersonal && (
          <Input.Search
            className="tm-lib-search"
            size="large"
            placeholder={t("subtitles.library.search", "Search by title")}
            allowClear
            enterButton
            loading={isFetching && Boolean(search)}
            onSearch={(value) => {
              setSearch(value.trim());
              setPage(1);
            }}
            aria-label={t("subtitles.library.search", "Search by title")}
          />
        )}
      </div>
      {body}
    </div>
  );
}

RecordingLibrary.propTypes = {
  mode: PropTypes.oneOf(["public", "personal"]).isRequired,
};
