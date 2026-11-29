import React, { useEffect, useRef, useState } from "react";
import { Button, Space, Typography } from "antd";
import { AudioOutlined, StopOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

export const MAX_RECORDING_SECONDS = 180;

function pickMimeType() {
  const MR = globalThis.MediaRecorder;
  if (!MR?.isTypeSupported) return "";
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MR.isTypeSupported(m)) || "";
}

export function recorderSupported() {
  return Boolean(globalThis.MediaRecorder && globalThis.navigator?.mediaDevices?.getUserMedia);
}

/** Records the microphone into one audio File, handed to onRecorded when stopped. */
export default function VoiceRecorder({ onRecorded, disabled = false }) {
  const { t } = useTranslation();
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState(null);
  const recorderRef = useRef(null);
  const timerRef = useRef(null);

  const cleanup = () => {
    clearInterval(timerRef.current);
    recorderRef.current?.stream?.getTracks().forEach((track) => track.stop());
  };
  useEffect(() => () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    cleanup();
  }, []);

  const start = async () => {
    setError(null);
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError(t("speaking.micBlocked", "Microphone access was blocked. Allow it in the browser settings."));
      return;
    }
    const mimeType = pickMimeType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks = [];
    recorder.ondataavailable = (e) => e.data?.size && chunks.push(e.data);
    recorder.onstop = () => {
      cleanup();
      setRecording(false);
      const type = (recorder.mimeType || mimeType || "audio/webm").split(";")[0];
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      const blob = new Blob(chunks, { type });
      if (blob.size) onRecorded?.(new File([blob], `recording-${Date.now()}.${ext}`, { type }));
    };
    recorderRef.current = recorder;
    recorder.start(1000);
    setSeconds(0);
    setRecording(true);
    timerRef.current = setInterval(() => {
      setSeconds((s) => {
        if (s + 1 >= MAX_RECORDING_SECONDS && recorder.state === "recording") recorder.stop();
        return s + 1;
      });
    }, 1000);
  };

  const stop = () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <Space direction="vertical">
      <Space>
        {recording ? (
          <Button danger icon={<StopOutlined />} onClick={stop}>
            {t("speaking.stopRecording", "Stop")} ({clock})
          </Button>
        ) : (
          <Button icon={<AudioOutlined />} onClick={start} disabled={disabled}>
            {t("speaking.record", "Record with the microphone")}
          </Button>
        )}
      </Space>
      {error && <Typography.Text type="danger">{error}</Typography.Text>}
    </Space>
  );
}
