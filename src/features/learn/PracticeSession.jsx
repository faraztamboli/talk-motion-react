import React, { useEffect, useRef, useState } from "react";
import { Alert, Button, Card, Progress, Result, Segmented, Space, Switch, Typography } from "antd";
import { CameraOutlined, CheckOutlined, RedoOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import MirrorCamera from "./MirrorCamera";
import { recordPractice } from "./api";

/** One sign: its video (normal or slow, optionally mirrored), the tip, and a mirror camera. */
function SignCard({ word, onRate, busy }) {
  const { t } = useTranslation();
  const videoRef = useRef(null);
  const [speed, setSpeed] = useState(1);
  const [mirror, setMirror] = useState(false);
  const [camera, setCamera] = useState(false);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, word.word]);

  return (
    <Card>
      <Typography.Title level={2} className="learn-word">{word.word}</Typography.Title>
      <div className={`learn-stage${camera ? " learn-stage-two" : ""}`}>
        <video
          key={word.videos[0].url}
          ref={videoRef}
          className={`learn-video${mirror ? " learn-mirror" : ""}`}
          src={word.videos[0].url}
          autoPlay
          loop
          muted
          playsInline
          onLoadedData={(e) => {
            e.currentTarget.playbackRate = speed;
          }}
          aria-label={t("learn.signVideo", "Sign video")}
        />
        {camera && <MirrorCamera />}
      </div>
      <Space wrap className="learn-controls">
        <Segmented
          value={speed}
          onChange={setSpeed}
          options={[
            { label: t("learn.normal", "Normal"), value: 1 },
            { label: t("learn.slow", "Slow"), value: 0.5 },
          ]}
          aria-label={t("learn.speed", "Speed")}
        />
        <label className="learn-switch">
          <Switch checked={mirror} onChange={setMirror} aria-label={t("learn.mirrorVideo", "Mirror the video")} />
          <span>{t("learn.mirrorVideo", "Mirror the video")}</span>
        </label>
        <Button icon={<CameraOutlined />} onClick={() => setCamera((c) => !c)} aria-pressed={camera}>
          {camera ? t("learn.hideCamera", "Hide my camera") : t("learn.showCamera", "Sign along with my camera")}
        </Button>
      </Space>
      <Typography.Paragraph className="learn-tip">{word.tip}</Typography.Paragraph>
      {camera && (
        <Typography.Paragraph type="secondary" className="learn-note">
          {t("learn.cameraNote", "Your camera picture stays on this phone. Nothing is recorded or sent.")}
        </Typography.Paragraph>
      )}
      <Typography.Text strong>{t("learn.howDidItGo", "How did it go?")}</Typography.Text>
      <Space wrap className="learn-rate">
        <Button size="large" type="primary" icon={<CheckOutlined />} onClick={() => onRate("got_it")} disabled={busy}>
          {t("learn.gotIt", "I've got it")}
        </Button>
        <Button size="large" icon={<RedoOutlined />} onClick={() => onRate("again")} disabled={busy}>
          {t("learn.again", "Practice again")}
        </Button>
      </Space>
    </Card>
  );
}

/** A short practice round over `words` (from buildSession). */
export default function PracticeSession({ words, onDone }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const [gotIt, setGotIt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (index >= words.length) {
    return (
      <Result
        status="success"
        title={t("learn.doneTitle", "Practice done")}
        subTitle={`${t("learn.doneCount", "Signs you said you've got")}: ${gotIt} / ${words.length}`}
        extra={
          <Button type="primary" onClick={onDone}>
            {t("learn.back", "Back to my signs")}
          </Button>
        }
      />
    );
  }

  const rate = async (result) => {
    setBusy(true);
    setError(null);
    try {
      await recordPractice(words[index].word, result);
      if (result === "got_it") setGotIt((n) => n + 1);
      setIndex((i) => i + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Space direction="vertical" style={{ width: "100%" }}>
      <div className="learn-session-head">
        <Progress
          percent={Math.round((index / words.length) * 100)}
          showInfo={false}
          aria-label={t("learn.sessionProgress", "Practice progress")}
        />
        <Typography.Text type="secondary">
          {index + 1} / {words.length}
        </Typography.Text>
        <Button type="link" onClick={onDone}>{t("learn.stop", "Stop")}</Button>
      </div>
      {error && <Alert type="warning" showIcon message={error} />}
      <SignCard key={words[index].word} word={words[index]} onRate={rate} busy={busy} />
    </Space>
  );
}
