import React, { useMemo } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Space } from "antd";
import { CheckOutlined, ReloadOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import SampleReplay from "../models/SampleReplay";
import BoardAvatar from "./BoardAvatar";
import { takeToAvatarItem } from "./boardLogic";

/**
 * "Does this look right?": a take shown on the avatar exactly as viewers will see it, next to the
 * hands as they were tracked, with Save and a way back. Used after recording with the camera and
 * after cutting a sign from a signed video.
 */
export default function TakeCheck({ frames, label, review, saving, error, onSave, onRetry, retryLabel, handsCaption }) {
  const { t } = useTranslation();
  const avatarItem = useMemo(() => (frames?.length ? takeToAvatarItem(frames, label) : null), [frames, label]);
  const problems = review?.problems || [];
  return (
    <div className="tm-board-check">
      <p className="tm-board-lead">{t("signBoard.record.checkLead", "Does this look right? The avatar will sign it like this.")}</p>
      <div className="tm-board-check-grid">
        <BoardAvatar item={avatarItem} caption={t("signBoard.record.avatarCaption", "How the avatar will sign it")} />
        <div className="tm-board-replay">
          <SampleReplay frames={frames || []} label={handsCaption} />
          <span className="tm-board-replay-caption">{handsCaption}</span>
        </div>
      </div>
      {problems.map((p) => (
        <Alert key={p} type="warning" showIcon message={p} className="tm-block-sm" />
      ))}
      {(review?.tips || []).map((p) => (
        <Alert key={p} type="info" showIcon message={p} className="tm-block-sm" />
      ))}
      {error && <Alert type="error" showIcon message={error} className="tm-block-sm" />}
      <Space className="tm-board-actions" wrap>
        <Button type="primary" size="large" icon={<CheckOutlined />} onClick={onSave} loading={saving} disabled={problems.length > 0}>
          {t("signBoard.record.save", "Save this sign")}
        </Button>
        <Button size="large" icon={<ReloadOutlined />} onClick={onRetry} disabled={saving}>
          {retryLabel || t("signBoard.record.again", "Try again")}
        </Button>
      </Space>
    </div>
  );
}

TakeCheck.propTypes = {
  frames: PropTypes.array,
  label: PropTypes.string,
  review: PropTypes.shape({ problems: PropTypes.array, tips: PropTypes.array }),
  saving: PropTypes.bool,
  error: PropTypes.string,
  onSave: PropTypes.func.isRequired,
  onRetry: PropTypes.func.isRequired,
  retryLabel: PropTypes.string,
  handsCaption: PropTypes.string,
};
