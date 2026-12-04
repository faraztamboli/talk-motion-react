import React, { useCallback, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Badge, Button, Drawer, Progress, Result, Space, Steps } from "antd";
import { CheckOutlined, ReloadOutlined, VideoCameraOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import useLandmarker from "../landmarks/useLandmarker";
import LandmarkerView from "../landmarks/LandmarkerView";
import useCaptureSession from "../models/collect/useCaptureSession";
import SampleReplay from "../models/SampleReplay";
import BoardAvatar from "./BoardAvatar";
import Example from "./Example";
import { takeToAvatarItem } from "./boardLogic";
import { useSaveBoardSignMutation } from "./signBoardApi";
import "../models/models.css";

/** Longest take: phrases need a little longer than a word. */
const MAX_SECONDS = 4;

function CaptureOverlay({ session }) {
  const { t } = useTranslation();
  if (session.phase === "countdown") {
    return (
      <div className="tm-capture-overlay" aria-live="assertive">
        <span className="tm-capture-count">{session.countdown}</span>
        <span>{t("signBoard.record.getReady", "Get ready to sign")}</span>
      </div>
    );
  }
  if (session.phase === "recording") {
    const pct = Math.min(100, Math.round((session.elapsed / session.maxMs) * 100));
    return (
      <div className="tm-capture-rec" aria-live="polite">
        <Badge status="error" text={t("signBoard.record.signNow", "Sign now, then lower your hands")} />
        <Progress percent={pct} showInfo={false} size="small" strokeColor="#ef4444" />
      </div>
    );
  }
  return null;
}

CaptureOverlay.propTypes = { session: PropTypes.object.isRequired };

/**
 * Record a board word in four steps: get ready (what it means here, how to sit), sign (a 3-2-1
 * countdown; stops when the hands drop), check (your take next to the avatar signing it) and done.
 * Nothing is sent until "Save this sign".
 */
export default function RecordDrawer({ row, open, onClose, onNext, nextLabel }) {
  const { t } = useTranslation();
  const [saveSign, saveState] = useSaveBoardSignMutation();
  const [saved, setSaved] = useState(false);

  const save = useCallback(
    async (frames) => {
      const res = await saveSign({ key: row.key, frames });
      if (res.error) throw Object.assign(new Error(res.error.message), { userMessage: res.error.message });
      setSaved(true);
      return { sampleCount: 1, captureId: null };
    },
    [row?.key, saveSign]
  );
  const session = useCaptureSession({ save, undo: async () => {}, maxSeconds: MAX_SECONDS });
  const lm = useLandmarker({ onFrame: session.onFrame });
  const { stop: stopCamera, start: startCamera, status: cameraStatus } = lm;

  // A new word: start over. Closing: camera off.
  useEffect(() => {
    setSaved(false);
    session.resetSession();
  }, [row?.key]);
  useEffect(() => {
    if (!open) stopCamera?.();
    else if (cameraStatus === "idle") startCamera?.();
  }, [open]);

  const avatarItem = useMemo(
    () => (session.take?.frames?.length ? takeToAvatarItem(session.take.frames, row?.label) : null),
    [session.take, row?.label]
  );

  if (!row) return null;
  const phase = saved ? "done" : session.phase;
  const step = { idle: 0, countdown: 1, recording: 1, review: 2, saving: 2, done: 3 }[phase] ?? 0;
  const cameraReady = cameraStatus === "running";
  const problems = session.take?.review.problems || [];

  const keep = () => session.keep();

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={Math.min(880, typeof window !== "undefined" ? window.innerWidth : 880)}
      destroyOnClose
      title={
        <span className="tm-board-drawer-title">
          {t("signBoard.record.title", "Record")} <strong>“{row.label}”</strong>
        </span>
      }
      className="tm-board-drawer"
    >
      <Steps
        size="small"
        current={step}
        className="tm-board-steps"
        items={[
          { title: t("signBoard.record.step1", "Get ready") },
          { title: t("signBoard.record.step2", "Sign") },
          { title: t("signBoard.record.step3", "Check") },
          { title: t("signBoard.record.step4", "Done") },
        ]}
      />

      {phase === "done" ? (
        <Result
          status="success"
          title={t("signBoard.record.doneTitle", "Added. Thank you!")}
          subTitle={t(
            "signBoard.record.doneText",
            "The avatar signs “{{word}}” in videos from now on, instead of spelling it.",
            { word: row.label }
          )}
          extra={
            <Space wrap>
              {onNext && (
                <Button type="primary" size="large" onClick={onNext}>
                  {nextLabel || t("signBoard.record.next", "Record the next word")}
                </Button>
              )}
              <Button size="large" onClick={onClose}>
                {t("signBoard.record.backToBoard", "Back to the list")}
              </Button>
            </Space>
          }
        />
      ) : phase === "review" || phase === "saving" ? (
        <div className="tm-board-check">
          <p className="tm-board-lead">{t("signBoard.record.checkLead", "Does this look right? The avatar will sign it like this.")}</p>
          <div className="tm-board-check-grid">
            <BoardAvatar item={avatarItem} caption={t("signBoard.record.avatarCaption", "How the avatar will sign it")} />
            <div className="tm-board-replay">
              <SampleReplay frames={session.take?.frames || []} label={t("signBoard.record.yourTake", "Your hands, as the camera saw them")} />
              <span className="tm-board-replay-caption">{t("signBoard.record.yourTake", "Your hands, as the camera saw them")}</span>
            </div>
          </div>
          {problems.map((p) => (
            <Alert key={p} type="warning" showIcon message={p} className="tm-block-sm" />
          ))}
          {session.take?.review.tips.map((p) => (
            <Alert key={p} type="info" showIcon message={p} className="tm-block-sm" />
          ))}
          {session.notice?.type === "error" && <Alert type="error" showIcon message={session.notice.text} className="tm-block-sm" />}
          <Space className="tm-board-actions" wrap>
            <Button
              type="primary"
              size="large"
              icon={<CheckOutlined />}
              onClick={keep}
              loading={phase === "saving" || saveState.isLoading}
              disabled={problems.length > 0}
            >
              {t("signBoard.record.save", "Save this sign")}
            </Button>
            <Button size="large" icon={<ReloadOutlined />} onClick={session.discard} disabled={phase === "saving"}>
              {t("signBoard.record.again", "Try again")}
            </Button>
          </Space>
        </div>
      ) : (
        <div className="tm-board-capture">
          <div className="tm-board-capture-side">
            <div className="tm-board-word" aria-hidden>
              {row.label}
            </div>
            {row.examples?.length > 0 && (
              <div className="tm-board-usage">
                <span className="tm-board-usage-title">{t("signBoard.record.usedLike", "How it's used in our videos")}</span>
                {row.examples.slice(0, 2).map((ex, i) => (
                  <Example key={i} example={ex} words={row.words} />
                ))}
              </div>
            )}
            <ul className="tm-board-tips">
              <li>{t("signBoard.record.tip1", "Sit so your face, shoulders and both hands are in view.")}</li>
              <li>{t("signBoard.record.tip2", "Press Start. After 3, 2, 1, sign it once at a natural pace.")}</li>
              <li>{t("signBoard.record.tip3", "Lower your hands when you're done. It stops by itself.")}</li>
            </ul>
          </div>
          <div className="tm-board-capture-main">
            <LandmarkerView
              lm={lm}
              idleTitle={t("signBoard.record.cameraOff", "Turn on your camera to record")}
              idleHint={t("signBoard.record.cameraHint", "Nothing is recorded until you press Start. Only the movement of your hands and body is saved, not the video.")}
              overlay={<CaptureOverlay session={session} />}
            />
            {session.notice && session.phase === "idle" && (
              <Alert type={session.notice.type === "error" ? "error" : "info"} showIcon message={session.notice.text} className="tm-block-sm" />
            )}
            <Space className="tm-board-actions" wrap>
              {session.phase === "idle" ? (
                <Button type="primary" danger size="large" icon={<VideoCameraOutlined />} onClick={session.start} disabled={!cameraReady}>
                  {t("signBoard.record.start", "Start")}
                </Button>
              ) : (
                <Button size="large" onClick={session.cancel}>
                  {t("signBoard.record.stop", "Cancel")}
                </Button>
              )}
            </Space>
          </div>
        </div>
      )}
    </Drawer>
  );
}

RecordDrawer.propTypes = {
  row: PropTypes.shape({ key: PropTypes.string, label: PropTypes.string, words: PropTypes.array, examples: PropTypes.array }),
  open: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  onNext: PropTypes.func,
  nextLabel: PropTypes.string,
};
