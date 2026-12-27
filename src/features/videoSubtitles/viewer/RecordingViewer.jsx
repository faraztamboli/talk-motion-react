import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Avatar, Button, Result, Skeleton, Space, Switch, Tag, Tooltip, Typography } from "antd";
import AccessibleConfirm from "../../../components/accessibility/AccessibleConfirm";
import { EditOutlined, UserOutlined, VideoCameraOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import SubtitledVideoPlayer from "./SubtitledVideoPlayer";
import {
  serverSupportsAvatarTrack,
  useGetAvatarTrackQuery,
  useGetRecordingDetailsQuery,
  useListRecordingsQuery,
  useSetRecordingPrivacyMutation,
  useSetRecordingSignedInVideoMutation,
} from "../recordingsApi";
import { isEnglish } from "./avatarTrack";
import { rpcErrorMessage } from "../../../api/rpc";
import ErrorBoundary from "../../../components/ErrorBoundary";
import VideoTiles from "../library/VideoTiles";
import { SignerChip } from "../../teach/pictures";
import "../videoSubtitles.css";
import "../studio.css";
import { useNotices } from "../../../components/accessibility/notices";
import RelatedActions from "../../destinations/RelatedActions";
import { VISIBILITY_ICONS, WhoCanWatchDialog, visibilityWords } from "../visibility/WhoCanWatch";
import { useLinkSecret, useVisibilityChoices } from "../visibility/visibility";

const MORE = { scope: "public", search: "", page: 1, pageSize: 5 };

/** Public videos to watch next: four others, as thumbnails. Nothing when there are none. */
function MoreVideos({ currentId }) {
  const { t } = useTranslation();
  const { data, error } = useListRecordingsQuery(MORE);
  const videos = (data?.rows || []).filter((v) => v.id !== String(currentId)).slice(0, 4);
  if (error || videos.length === 0) return null;
  return (
    <section className="tm-viewer-more" aria-labelledby="tm-viewer-more">
      <div className="tm-viewer-more__head">
        <Typography.Title level={2} id="tm-viewer-more" className="tm-viewer-more__title">
          {t("subtitles.viewer.more", "More videos to watch")}
        </Typography.Title>
        <Link to="/video-subtitles/library">{t("subtitles.viewer.seeAll", "See all")}</Link>
      </div>
      <VideoTiles videos={videos} />
    </section>
  );
}

/** /video-subtitles/library/:recordingId — watch a recording with its signer and captions. */
export default function RecordingViewer() {
  const { t } = useTranslation();
  const { recordingId } = useParams();
  const navigate = useNavigate();
  const [messageApi, contextHolder] = useNotices();
  const [pollMs, setPollMs] = useState(0);
  const link = useLinkSecret(); // from a link someone gave (WP21)
  const choices = useVisibilityChoices();
  const [whoOpen, setWhoOpen] = useState(false);
  const { data, error, isLoading, refetch } = useGetRecordingDetailsQuery(link ? { id: recordingId, link } : recordingId, { skip: !recordingId, pollingInterval: pollMs });
  // Signing that is still being prepared appears by itself when it is ready.
  const preparing = (data?.shots || []).filter((s) => s.status === "processing").length;
  useEffect(() => setPollMs(preparing ? 5000 : 0), [preparing]);
  const [setPrivacy, privacyState] = useSetRecordingPrivacyMutation();
  const [setSignedInVideo, signedInVideoState] = useSetRecordingSignedInVideoMutation();
  // The avatar signs the English captions. Sentences still being glossed arrive by polling.
  const englishTrack = (data?.captions || []).find((c) => isEnglish(c.language) && c.cues?.length);
  const [avatarPollMs, setAvatarPollMs] = useState(0);
  const avatarQuery = useGetAvatarTrackQuery(
    { id: recordingId, language: englishTrack?.language || "en", ...(link ? { link } : {}) },
    { skip: !englishTrack || !serverSupportsAvatarTrack(), pollingInterval: avatarPollMs }
  );
  const avatarPending = avatarQuery?.data?.pending || 0;
  const avatarFailed = avatarQuery?.data?.failed || 0;
  useEffect(() => setAvatarPollMs(avatarPending ? 3000 : avatarFailed ? 30000 : 0), [avatarPending, avatarFailed]);

  if (isLoading) {
    return (
      <div className="tm-sub-page">
        <Skeleton active paragraph={{ rows: 8 }} />
      </div>
    );
  }

  if (error || !data) {
    const notFound = error?.code === "not_found";
    return (
      <div className="tm-sub-page">
        <Result
          status={notFound ? "404" : "warning"}
          title={notFound ? (link ? t("subtitles.viewer.linkEnded", "This link doesn't open the video") : t("subtitles.viewer.notFound", "This recording isn't available")) : t("subtitles.viewer.loadFailed", "The recording couldn't be loaded")}
          subTitle={notFound ? (link ? t("subtitles.viewer.linkEndedHelp", "The link may have been ended, or the video deleted. Ask the person who sent it for a new link.") : t("subtitles.viewer.notFoundHelp", "It may have been deleted, or it isn't shared with you.")) : rpcErrorMessage(error)}
          extra={[
            !notFound && (
              <Button key="retry" type="primary" onClick={refetch}>
                {t("subtitles.tryAgain", "Try again")}
              </Button>
            ),
            <Link key="library" to="/video-subtitles/library">
              <Button>{t("subtitles.viewer.toLibrary", "Browse the library")}</Button>
            </Link>,
          ].filter(Boolean)}
        />
      </div>
    );
  }

  const { recording, playable, captions, canEdit } = data;
  const signed = playable.length > 0 || recording.signedInVideo;
  const who = choices && recording.visibility ? { name: visibilityWords(t)[recording.visibility].name, Icon: VISIBILITY_ICONS[recording.visibility] } : null;

  const toggleSignedInVideo = async (next) => {
    const res = await setSignedInVideo({ id: recording.id, signedInVideo: next });
    if (res.error) messageApi.error(rpcErrorMessage(res.error));
  };

  const togglePrivacy = async (next) => {
    const res = await setPrivacy({ id: recording.id, isPublic: next });
    if (res.error) messageApi.error(rpcErrorMessage(res.error));
    else messageApi.success(next ? t("subtitles.publish.nowPublic", "Anyone signed in can now find and watch it.") : t("subtitles.publish.nowPrivate", "Only you (and people you share it with) can watch it now."));
  };

  return (
    <div className="tm-sub-page tm-viewer-page">
      {contextHolder}
      <header className="tm-viewer-header">
        <div>
          <Typography.Title level={1} className="tm-viewer-title">{recording.title}</Typography.Title>
          <Space size="small" wrap>
            <Avatar size="small" src={recording.creator?.img || undefined} icon={<UserOutlined />} />
            <Typography.Text type="secondary">{recording.creator?.fullname || recording.creator?.username || recording.owner}</Typography.Text>
            {recording.youtubeAuthor && (
              <Typography.Text type="secondary">
                · {t("subtitles.viewer.videoBy", "video by {{author}}", { author: recording.youtubeAuthor })}
              </Typography.Text>
            )}
          </Space>
          <div className="tm-viewer-chips">
            {playable.length > 0 && <SignerChip label={t("subtitles.viewer.hasSigner", "ASL signer")} />}
            {recording.signedInVideo && <SignerChip label={t("subtitles.viewer.signedInVideo", "Signed in the video")} />}
            {choices && !signed && !preparing && <Tag bordered={false}>{t("subtitles.library.noSigner", "No signer")}</Tag>}
            {captions.length > 0 && <Tag color="blue" bordered={false}>{t("subtitles.viewer.hasCaptions", "Captions")}</Tag>}
            {choices && captions.length === 0 && <Tag bordered={false}>{t("subtitles.library.noCaptions", "No captions")}</Tag>}
          </div>
          {choices && signed && (
            <p className="tm-lib-unchecked">{t("subtitles.viewer.unchecked", "TalkMotion has not checked the signing in this video.")}</p>
          )}
        </div>
        {canEdit && (
          <Space wrap>
            {who ? (
              <Button icon={<who.Icon aria-hidden />} onClick={() => setWhoOpen(true)}>
                {t("subtitles.who.saved", "Who can watch: {{name}}", { name: who.name })}
              </Button>
            ) : <AccessibleConfirm
              title={recording.isPublic ? t("subtitles.publish.makePrivateQ", "Make this recording private?") : t("subtitles.publish.makePublicQ", "Make this recording public?")}
              onConfirm={() => togglePrivacy(!recording.isPublic)}
              okText={t("subtitles.publish.confirm", "Yes")}
            >
              <Switch
                checked={recording.isPublic}
                loading={privacyState.isLoading}
                checkedChildren={t("subtitles.public", "Public")}
                unCheckedChildren={t("subtitles.private", "Private")}
                aria-label={t("subtitles.publish.visibility", "Who can watch")}
              />
            </AccessibleConfirm>}
            <Tooltip
              title={t(
                "subtitles.viewer.signedInVideoHelp",
                "Turn on when the YouTube video itself shows someone signing, such as an ASL lesson or a story told in ASL."
              )}
            >
              <label className="tm-viewer-switch">
                <Switch
                  size="small"
                  checked={Boolean(recording.signedInVideo)}
                  loading={signedInVideoState.isLoading}
                  onChange={toggleSignedInVideo}
                />
                {t("subtitles.viewer.signedInVideo", "Signed in the video")}
              </label>
            </Tooltip>
            <Button icon={<EditOutlined />} onClick={() => navigate(`/video-subtitles/designer/${recording.id}`)}>
              {t("subtitles.viewer.edit", "Edit")}
            </Button>
          </Space>
        )}
      </header>

      <ErrorBoundary>
        <SubtitledVideoPlayer
          videoId={recording.videoId}
          shots={playable}
          captions={captions}
          preparing={preparing}
          signedInVideo={Boolean(recording.signedInVideo)}
          avatarTrack={englishTrack ? avatarQuery?.data || null : null}
          emptyAction={
            canEdit ? (
              <Button type="primary" icon={<VideoCameraOutlined />} onClick={() => navigate(`/video-subtitles/designer/${recording.id}`)}>
                {t("subtitles.viewer.recordSigning", "Record signing")}
              </Button>
            ) : null
          }
        />
      </ErrorBoundary>

      {(recording.description || recording.youtubeTitle) && (
        <section className="tm-viewer-about" aria-labelledby="tm-viewer-about">
          <Typography.Title level={2} id="tm-viewer-about" className="tm-viewer-about__title">
            {t("subtitles.viewer.about", "About this video")}
          </Typography.Title>
          {recording.description && (
            <Typography.Paragraph className="tm-viewer-description">{recording.description}</Typography.Paragraph>
          )}
          {recording.youtubeTitle && (
            <Typography.Text type="secondary">
              {t("subtitles.viewer.original", "Original video: “{{title}}”", { title: recording.youtubeTitle })}
              {recording.youtubeAuthor ? ` · ${recording.youtubeAuthor}` : ""}
            </Typography.Text>
          )}
        </section>
      )}

      {who && <WhoCanWatchDialog recordingId={whoOpen ? recording.id : null} title={recording.title} onClose={() => setWhoOpen(false)} />}

      <RelatedActions screen="video" />

      <ErrorBoundary compact>
        <MoreVideos currentId={recording.id} />
      </ErrorBoundary>
    </div>
  );
}
