import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Drawer, Empty, Progress, Result, Slider, Space, Spin, Steps } from "antd";
import { PauseOutlined, PlayCircleOutlined, ScissorOutlined, StepBackwardOutlined, StepForwardOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import Example from "./Example";
import TakeCheck from "./TakeCheck";
import { reviewTake } from "../models/collect/captureLogic";
import { useFindBoardSignClipsQuery, useSaveBoardSignMutation } from "./signBoardApi";
import { MAX_SECONDS, MIN_SECONDS, takeFromVideo } from "./videoTake";

const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/**
 * Cut a word's sign from one of our signed videos: the moments where the word is said while a
 * signer was recorded are listed; the expert plays one, marks where the sign starts and ends, and
 * the movements of that part are tracked in the browser, checked on the avatar and saved.
 */
export default function ClipDrawer({ row, open, onClose, onNext, nextLabel }) {
  const { t } = useTranslation();
  const { data, isFetching, error } = useFindBoardSignClipsQuery(row?.key, { skip: !open || !row });
  const [saveSign, saveState] = useSaveBoardSignMutation();
  const clips = data?.clips || [];
  const [chosen, setChosen] = useState(0);
  const [range, setRange] = useState([0, 0]);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [phase, setPhase] = useState("pick"); // pick | tracking | check | done
  const [progress, setProgress] = useState(0);
  const [take, setTake] = useState(null);
  const [problem, setProblem] = useState(null);
  const videoRef = useRef(null);
  const stopAt = useRef(null);
  const abortRef = useRef(null);
  const clip = clips[chosen] || null;

  // A new word: start over.
  useEffect(() => {
    setChosen(0);
    setPhase("pick");
    setTake(null);
    setProblem(null);
  }, [row?.key]);
  // A new clip: select its whole window.
  useEffect(() => {
    if (clip) {
      setRange([clip.start, clip.end]);
      setNow(clip.start);
    }
  }, [clip?.shot_id, clip?.start, clip?.end]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const playFrom = useCallback(async (from, until) => {
    const v = videoRef.current;
    if (!v) return;
    stopAt.current = until;
    v.currentTime = from;
    try {
      await v.play();
    } catch {
      setPlaying(false);
    }
  }, []);
  const pause = () => videoRef.current?.pause();

  // Keep the time shown and stop at the end of what is being played.
  useEffect(() => {
    if (!playing) return undefined;
    let raf;
    const tick = () => {
      const v = videoRef.current;
      if (!v) return;
      setNow(v.currentTime);
      if (stopAt.current != null && v.currentTime >= stopAt.current) v.pause();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const seekTo = (time) => {
    const v = videoRef.current;
    if (v) v.currentTime = time;
    setNow(time);
  };

  const useThisPart = async () => {
    setProblem(null);
    setPhase("tracking");
    setProgress(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const frames = await takeFromVideo(videoRef.current, range[0], range[1], { onProgress: setProgress, signal: controller.signal });
      setTake({ frames, review: reviewTake(frames) });
      setPhase("check");
    } catch (err) {
      setProblem(
        err?.code === "blocked"
          ? t("signBoard.clips.blocked", "This browser won't let the page read this video. Try Chrome or Edge, or record the sign instead.")
          : err?.message || t("signBoard.clips.failed", "The signer's hands couldn't be tracked in this part.")
      );
      setPhase("pick");
    }
  };

  const save = async () => {
    const res = await saveSign({ key: row.key, frames: take.frames, fromRecording: clip.recording_id });
    if (res.error) setProblem(res.error.message);
    else setPhase("done");
  };

  if (!row) return null;
  const length = range[1] - range[0];
  const step = { pick: 0, tracking: 0, check: 1, done: 2 }[phase];

  return (
    <Drawer
      open={open}
      onClose={() => {
        abortRef.current?.abort();
        onClose();
      }}
      width={Math.min(960, typeof window !== "undefined" ? window.innerWidth : 960)}
      destroyOnClose
      className="tm-board-drawer"
      title={
        <span className="tm-board-drawer-title">
          {t("signBoard.clips.title", "Find")} <strong>“{row.label}”</strong> {t("signBoard.clips.titleEnd", "in our signed videos")}
        </span>
      }
    >
      <Steps
        size="small"
        current={step}
        className="tm-board-steps"
        items={[
          { title: t("signBoard.clips.step1", "Mark the sign") },
          { title: t("signBoard.record.step3", "Check") },
          { title: t("signBoard.record.step4", "Done") },
        ]}
      />

      {phase === "done" ? (
        <Result
          status="success"
          title={t("signBoard.record.doneTitle", "Added. Thank you!")}
          subTitle={t("signBoard.record.doneText", "The avatar signs “{{word}}” in videos from now on, instead of spelling it.", { word: row.label })}
          extra={
            <Space wrap>
              {onNext && (
                <Button type="primary" size="large" onClick={onNext}>
                  {nextLabel}
                </Button>
              )}
              <Button size="large" onClick={onClose}>
                {t("signBoard.record.backToBoard", "Back to the list")}
              </Button>
            </Space>
          }
        />
      ) : phase === "check" ? (
        <TakeCheck
          frames={take?.frames}
          label={row.label}
          review={take?.review}
          saving={saveState.isLoading}
          error={problem}
          onSave={save}
          onRetry={() => {
            setProblem(null);
            setPhase("pick");
          }}
          retryLabel={t("signBoard.clips.markAgain", "Mark it again")}
          handsCaption={t("signBoard.clips.signerHands", "The signer's hands, as tracked")}
        />
      ) : isFetching ? (
        <div className="tm-board-center">
          <Spin />
        </div>
      ) : error ? (
        <Alert type="error" showIcon message={error.message} />
      ) : clips.length === 0 ? (
        <Empty
          description={t(
            "signBoard.clips.none",
            "“{{word}}” isn't said in any of our signed videos yet. A video counts when it has captions and a signer, and it's public or yours.",
            { word: row.label }
          )}
        />
      ) : (
        <div className="tm-board-clips">
          <div className="tm-board-clip-list" role="listbox" aria-label={t("signBoard.clips.listAria", "Where it is said")}>
            <span className="tm-board-usage-title">
              {t("signBoard.clips.where", "Where it's said ({{n}})", { n: clips.length })}
            </span>
            {clips.map((c, i) => (
              <button
                type="button"
                key={`${c.shot_id}-${c.start}`}
                role="option"
                aria-selected={i === chosen}
                className={`tm-board-clip${i === chosen ? " is-chosen" : ""}`}
                onClick={() => {
                  pause();
                  setChosen(i);
                }}
                disabled={phase === "tracking"}
              >
                <Example example={c} words={row.words} link={false} />
              </button>
            ))}
          </div>
          <div className="tm-board-clip-main">
            <ol className="tm-board-clip-help">
              <li>{t("signBoard.clips.help1", "Play the clip and watch for the sign.")}</li>
              <li>{t("signBoard.clips.help2", "Press “Starts here” as the signer begins it, and “Ends here” when it's done. The bar shows your part.")}</li>
              <li>{t("signBoard.clips.help3", "Play your part to check it, then press “Use this part”.")}</li>
            </ol>
            <div className="tm-board-clip-video">
              <video
                ref={videoRef}
                key={clip.video_url}
                src={clip.video_url}
                crossOrigin="anonymous"
                playsInline
                muted
                preload="auto"
                onPlay={() => setPlaying(true)}
                onPause={() => {
                  setPlaying(false);
                  setNow(videoRef.current?.currentTime || 0);
                }}
                onLoadedMetadata={() => seekTo(clip.start)}
              />
              {phase === "tracking" && (
                <div className="tm-board-clip-tracking" role="status">
                  <Progress type="circle" percent={Math.round(progress * 100)} size={84} />
                  <span>{t("signBoard.clips.tracking", "Reading the signer's hands…")}</span>
                </div>
              )}
            </div>
            <div className="tm-board-clip-time" aria-live="off">
              {fmt(now)} · {t("signBoard.clips.yourPart", "your part: {{from}} to {{to}} ({{len}} s)", { from: fmt(range[0]), to: fmt(range[1]), len: length.toFixed(1) })}
            </div>
            <Slider
              range
              min={clip.start}
              max={clip.end}
              step={0.05}
              value={range}
              onChange={(v) => setRange(v)}
              tooltip={{ formatter: (v) => fmt(v) }}
              disabled={phase === "tracking"}
              aria-label={t("signBoard.clips.rangeAria", "The part with the sign")}
            />
            <div className="tm-board-clip-controls">
              {playing ? (
                <Button size="large" icon={<PauseOutlined />} onClick={pause}>
                  {t("signBoard.clips.pause", "Pause")}
                </Button>
              ) : (
                <Button size="large" icon={<PlayCircleOutlined />} onClick={() => playFrom(clip.start, clip.end)} disabled={phase === "tracking"}>
                  {t("signBoard.clips.playAll", "Play the clip")}
                </Button>
              )}
              <Button size="large" icon={<StepBackwardOutlined />} onClick={() => setRange([Math.min(now, range[1] - MIN_SECONDS), range[1]])} disabled={phase === "tracking"}>
                {t("signBoard.clips.starts", "Starts here")}
              </Button>
              <Button size="large" icon={<StepForwardOutlined />} onClick={() => setRange([range[0], Math.max(now, range[0] + MIN_SECONDS)])} disabled={phase === "tracking"}>
                {t("signBoard.clips.ends", "Ends here")}
              </Button>
              <Button size="large" onClick={() => playFrom(range[0], range[1])} disabled={phase === "tracking"}>
                {t("signBoard.clips.playPart", "Play my part")}
              </Button>
            </div>
            {length > MAX_SECONDS && (
              <Alert type="info" showIcon message={t("signBoard.clips.tooLong", "Mark just the sign: at most {{n}} seconds.", { n: MAX_SECONDS })} />
            )}
            {problem && <Alert type="error" showIcon message={problem} className="tm-block-sm" />}
            <Button
              type="primary"
              size="large"
              icon={<ScissorOutlined />}
              className="tm-board-clip-use"
              onClick={useThisPart}
              loading={phase === "tracking"}
              disabled={length < MIN_SECONDS || length > MAX_SECONDS}
            >
              {t("signBoard.clips.use", "Use this part")}
            </Button>
          </div>
        </div>
      )}
    </Drawer>
  );
}

ClipDrawer.propTypes = {
  row: PropTypes.shape({ key: PropTypes.string, label: PropTypes.string, words: PropTypes.array }),
  open: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  onNext: PropTypes.func,
  nextLabel: PropTypes.string,
};
