import React from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { Avatar, Button, Card, Space, Switch, Tag, Tooltip, Typography } from "antd";
import AccessibleConfirm from "../../../components/accessibility/AccessibleConfirm";
import { DeleteOutlined, EditOutlined, UserOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import useNavState from "../../../hooks/useNavState";
import LessonThumb from "../../teach/LessonThumb";
import { isSigned } from "./VideoTiles";
import { VISIBILITY_ICONS, visibilityWords } from "../visibility/WhoCanWatch";

/**
 * One recording in a library grid. Owner actions only on the owner's own recordings.
 * `onWho`: opens the four choices of who can watch (WP21); without it, the public switch.
 * `labels`: also say what the video does not have (WP21).
 */
export default function RecordingCard({ recording, ownerActions, onTogglePrivacy, onWho, onDelete, busy, labels }) {
  const { t } = useTranslation();
  const href = `/video-subtitles/library/${recording.id}`;
  const signed = isSigned(recording);
  const navState = useNavState();
  const who = onWho && recording.visibility ? { name: visibilityWords(t)[recording.visibility].name, Icon: VISIBILITY_ICONS[recording.visibility] } : null;

  const cover = (
    <Link to={href} state={navState} className="tm-lib-thumb">
      {/* Words in the link, not an aria-label: the name then also has what is written on the
          picture (its length, and that it has a signer). */}
      <span className="tm-visually-hidden">{t("subtitles.library.watch", "Watch {{title}}", { title: recording.title })}</span>
      <LessonThumb
        lesson={{ type: "recording", thumbnailUrl: recording.thumbnailUrl, signed: signed, signedInVideo: Boolean(recording.signedInVideo) }}
      />
      {recording.duration ? <span className="tm-lib-duration">{Math.floor(recording.duration / 60)}:{String(Math.floor(recording.duration % 60)).padStart(2, "0")}</span> : null}
    </Link>
  );

  const actions = ownerActions
    ? [
        <Tooltip key="edit" title={t("subtitles.library.edit", "Edit")}>
          <Link to={`/video-subtitles/designer/${recording.id}`} aria-label={t("subtitles.library.edit", "Edit")}>
            <EditOutlined />
          </Link>
        </Tooltip>,
        who ? (
          <Tooltip key="who" title={t("subtitles.publish.visibility", "Who can watch")}>
            <Button type="text" size="small" icon={<who.Icon aria-hidden />} onClick={() => onWho(recording)} aria-label={t("subtitles.who.change", "Who can watch: {{name}}. Change", { name: who.name })} />
          </Tooltip>
        ) : <AccessibleConfirm
          key="privacy"
          title={recording.isPublic ? t("subtitles.publish.makePrivateQ", "Make this recording private?") : t("subtitles.publish.makePublicQ", "Make this recording public?")}
          onConfirm={() => onTogglePrivacy(recording, !recording.isPublic)}
          okText={t("subtitles.publish.confirm", "Yes")}
        >
          <Switch
            size="small"
            checked={recording.isPublic}
            loading={busy === "privacy"}
            checkedChildren={t("subtitles.public", "Public")}
            unCheckedChildren={t("subtitles.private", "Private")}
            aria-label={t("subtitles.publish.visibility", "Who can watch")}
          />
        </AccessibleConfirm>,
        <AccessibleConfirm
          key="delete"
          title={t("subtitles.library.deleteQ", "Delete this recording?")}
          description={t("subtitles.library.deleteHelp", "Its signing and captions are deleted. This can't be undone.")}
          okText={t("subtitles.delete", "Delete")}
          okButtonProps={{ danger: true }}
          onConfirm={() => onDelete(recording)}
        >
          <Button type="text" danger size="small" icon={<DeleteOutlined />} loading={busy === "delete"} aria-label={t("subtitles.library.delete", "Delete recording")} />
        </AccessibleConfirm>,
      ]
    : undefined;

  return (
    <Card className="tm-lib-card" cover={cover} actions={actions} hoverable>
      <Link to={href} state={navState} className="tm-lib-title">
        <Typography.Text strong ellipsis={{ tooltip: recording.title }}>
          {recording.title}
        </Typography.Text>
      </Link>
      {!ownerActions && (
        <Space size={6} className="tm-lib-creator">
          <Avatar size={20} src={recording.creator?.img || undefined} icon={<UserOutlined />} />
          <Typography.Text type="secondary" ellipsis>
            {recording.creator?.fullname || recording.creator?.username || recording.owner}
          </Typography.Text>
        </Space>
      )}
      <Space size={4} wrap className="tm-lib-tags">
        {ownerActions && <Tag color={recording.isPublic ? "green" : "default"}>{who ? who.name : recording.isPublic ? t("subtitles.public", "Public") : t("subtitles.private", "Private")}</Tag>}
        {ownerActions && recording.signedInVideo && (
          <Tag color="success">{t("subtitles.library.signedInVideo", "Signed in the video")}</Tag>
        )}
        {ownerActions && signed === true && !recording.signedInVideo && (
          <Tag color="success">{t("subtitles.library.signerAdded", "Signer added")}</Tag>
        )}
        {ownerActions && signed === false && <Tag color="orange">{t("subtitles.library.needsSigner", "Needs a signer")}</Tag>}
        {labels && !ownerActions && signed === true && (
          <Tag color="success">{recording.signedInVideo ? t("subtitles.library.signedInVideo", "Signed in the video") : t("subtitles.library.signerAdded", "Signer added")}</Tag>
        )}
        {labels && !ownerActions && signed === false && <Tag>{t("subtitles.library.noSigner", "No signer")}</Tag>}
        {recording.captionCount ? <Tag color="blue">{t("subtitles.library.captions", "Captions")}</Tag> : null}
        {labels && recording.captionCount === 0 && <Tag>{t("subtitles.library.noCaptions", "No captions")}</Tag>}
      </Space>
    </Card>
  );
}

RecordingCard.propTypes = {
  recording: PropTypes.object.isRequired,
  ownerActions: PropTypes.bool,
  onTogglePrivacy: PropTypes.func,
  onWho: PropTypes.func,
  labels: PropTypes.bool,
  onDelete: PropTypes.func,
  busy: PropTypes.string,
};
