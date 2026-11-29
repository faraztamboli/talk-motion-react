import React, { useEffect, useRef, useState } from "react";
import { Typography } from "antd";
import { useTranslation } from "react-i18next";

/**
 * The learner's own camera, mirrored like a mirror, to sign along with the video. The picture
 * stays on this device: nothing is recorded or sent.
 */
export default function MirrorCamera() {
  const { t } = useTranslation();
  const videoRef = useRef(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let stream = null;
    let cancelled = false;
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) {
      setError(t("learn.noCamera", "This browser can't use the camera."));
      return undefined;
    }
    media
      .getUserMedia({ video: { facingMode: "user" }, audio: false })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = s;
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch(() => setError(t("learn.cameraBlocked", "Camera access was blocked. Allow it in the browser settings.")));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [t]);

  if (error) return <Typography.Text type="danger">{error}</Typography.Text>;
  return (
    <video
      ref={videoRef}
      className="learn-video learn-mirror"
      autoPlay
      muted
      playsInline
      aria-label={t("learn.yourCamera", "Your camera, like a mirror")}
    />
  );
}
