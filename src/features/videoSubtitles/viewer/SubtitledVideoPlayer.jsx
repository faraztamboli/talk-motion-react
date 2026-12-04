import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Checkbox, Segmented, Select, Space, Tooltip } from "antd";
import {
  BorderOuterOutlined,
  CompressOutlined,
  ExpandOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FontSizeOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import useSignerSync from "./useSignerSync";
import useAvatarTrack from "./useAvatarTrack";
import AvatarOverlay from "./AvatarOverlay";
import SignSetPicker from "../../translator/avatar/SignSetPicker";
import { isExperimentalSet, useSignSet } from "../../translator/avatar/signSets";
import { avatarTrackUsable, signingSources } from "./avatarTrack";
import { findCueIndexAt } from "../captions/cueOps";

const LAYOUT_KEY = "tm_signer_layout";
const SIZES = { s: 22, m: 32, l: 44 }; // % of the video's width
const CORNERS = ["br", "bl", "tl", "tr"];
const MODES = ["pip", "side"];
const SOURCE_KEY = "tm_signing_source";
const KEEP_UP_KEY = "tm_avatar_keep_up";
const NO_SHOTS = [];
const NO_CUES = [];

function readPref(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writePref(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // per-viewer convenience only
  }
}

function loadLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}");
    return {
      mode: MODES.includes(saved.mode) ? saved.mode : "pip",
      visible: saved.visible !== false,
      size: SIZES[saved.size] ? saved.size : "m",
      corner: CORNERS.includes(saved.corner) ? saved.corner : "br",
      pos: saved.pos && Number.isFinite(saved.pos.x) && Number.isFinite(saved.pos.y) ? saved.pos : null,
      captions: saved.captions !== false,
    };
  } catch {
    return { mode: "pip", visible: true, size: "m", corner: "br", pos: null, captions: true };
  }
}

function saveLayout(layout) {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // per-viewer convenience only
  }
}

/**
 * YouTube video with the recorded signer and text captions.
 * The signer shows picture-in-picture (hide, resize, drag, or snap to a corner) or side by side
 * with the video; captions can be turned off or switched to another language. Fullscreen
 * covers the whole player, overlays included.
 *
 * preparing: segments still being prepared on the server (shown as a notice, not as "no signing").
 * emptyAction: a button to offer when there is no signing yet (the owner's "Record signing").
 * signedInVideo: the YouTube video itself shows someone signing, so "no signing yet" isn't said.
 * avatarTrack: the captions with their ASL gloss (normalizeAvatarTrack). When the avatar can sign
 * them, the viewer picks "ASL signer", "Avatar" or "Off" (remembered); the recorded signer plays
 * first when there is one. The avatar is always labelled as computer-made.
 */
export default function SubtitledVideoPlayer({ videoId, shots, captions, preparing = 0, emptyAction = null, signedInVideo = false, avatarTrack = null }) {
  const { t } = useTranslation();
  const wrapRef = useRef(null);
  const hasSigner = shots.length > 0;
  const hasAvatar = avatarTrackUsable(avatarTrack);
  const [chosen, setChosen] = useState(() => readPref(SOURCE_KEY, null));
  const sources = signingSources({ hasSigner, hasAvatar, saved: chosen });
  // Without the avatar there is nothing to choose: the recorded signer shows, as before.
  const source = hasAvatar ? sources.initial : hasSigner ? "signer" : "off";
  const chooseSource = (next) => {
    setChosen(next);
    writePref(SOURCE_KEY, next);
  };
  const [keepUp, setKeepUp] = useState(() => readPref(KEEP_UP_KEY, "1") !== "0");
  const [signSet, setSignSet] = useSignSet();
  const signerOn = source === "signer";
  const avatarOn = source === "avatar";
  const sync = useSignerSync({ videoId, shots: signerOn ? shots : NO_SHOTS });
  const avatarRun = useAvatarTrack({
    cues: avatarTrack?.cues || NO_CUES,
    enabled: avatarOn,
    time: sync.time,
    playing: sync.playing,
    playerRef: sync.player,
    keepUp,
    signSet,
  });
  const [layout, setLayout] = useState(loadLayout);
  const [fullscreen, setFullscreen] = useState(false);
  const [language, setLanguage] = useState(captions?.[0]?.language || null);
  const drag = useRef(null);

  useEffect(() => saveLayout(layout), [layout]);
  useEffect(() => {
    if (!captions?.some((c) => c.language === language)) setLanguage(captions?.[0]?.language || null);
  }, [captions, language]);

  // Esc or the browser's own controls can leave fullscreen; follow them.
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else wrapRef.current?.requestFullscreen?.().catch(() => {});
  };

  const track = captions?.find((c) => c.language === language) || null;
  const cueIndex = layout.captions && track ? findCueIndexAt(track.cues, Math.round(sync.time * 1000)) : -1;
  const cue = cueIndex >= 0 ? track.cues[cueIndex] : null;

  // Drag the signer anywhere over the video (pointer events: mouse, touch and pen).
  const side = layout.mode === "side";
  const overlayShown = (signerOn && layout.visible) || avatarOn;

  const onPointerDown = useCallback((event) => {
    if (side) return;
    if (event.button !== undefined && event.button !== 0) return;
    const box = wrapRef.current?.getBoundingClientRect();
    const el = event.currentTarget.getBoundingClientRect();
    if (!box) return;
    drag.current = { dx: event.clientX - el.left, dy: event.clientY - el.top, box, w: el.width, h: el.height, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, [side]);

  const onPointerMove = useCallback((event) => {
    const d = drag.current;
    if (!d) return;
    const x = Math.min(Math.max(0, event.clientX - d.box.left - d.dx), d.box.width - d.w);
    const y = Math.min(Math.max(0, event.clientY - d.box.top - d.dy), d.box.height - d.h);
    d.moved = true;
    setLayout((l) => ({ ...l, pos: { x: (x / d.box.width) * 100, y: (y / d.box.height) * 100 } }));
  }, []);

  const onPointerUp = useCallback(() => {
    drag.current = null;
  }, []);

  const signerStyle = side
    ? undefined
    : layout.pos
      ? { width: `${SIZES[layout.size]}%`, left: `${layout.pos.x}%`, top: `${layout.pos.y}%` }
      : { width: `${SIZES[layout.size]}%` };

  if (!videoId) {
    return <Alert type="error" showIcon message={t("subtitles.viewer.noVideo", "This recording has no YouTube video.")} />;
  }

  return (
    <div className={`tm-viewer ${fullscreen ? "is-fullscreen" : ""} ${side && overlayShown ? "is-side" : ""}`} ref={wrapRef}>
      <div className="tm-viewer-stage">
        <div className="tm-viewer-player" ref={sync.containerRef} />
        {sync.error && (
          <div className="tm-sub-player-error" role="alert">
            <strong>{t("subtitles.playerError", "The video can't play")}</strong>
            <span>{sync.error}</span>
          </div>
        )}

        {signerOn && (
          <div
            className={`tm-viewer-signer ${layout.pos || side ? "" : `is-${layout.corner}`} ${layout.visible && sync.activeShotId ? "" : "is-hidden"} ${side && layout.visible ? "is-side-slot" : ""}`}
            style={signerStyle}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            role="group"
            aria-label={t("subtitles.viewer.signer", "Sign-language interpreter (drag to move)")}
          >
            <video ref={sync.signerRef} muted playsInline preload="auto" onError={sync.onSignerError} className="tm-viewer-signer-video" />
            {sync.needsTap && (
              <button type="button" className="tm-viewer-tap" onClick={sync.tapToPlay}>
                {t("subtitles.viewer.tap", "Tap to show the signer")}
              </button>
            )}
          </div>
        )}
        {avatarOn && (
          <div
            className={`tm-viewer-signer is-avatar ${layout.pos || side ? "" : `is-${layout.corner}`} ${side ? "is-side-slot" : ""}`}
            style={signerStyle}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            role="group"
            aria-label={t("subtitles.viewer.avatarGroup", "Signing avatar, made by computer from the captions (drag to move)")}
          >
            <AvatarOverlay avatar={avatarRun.avatar} waiting={avatarRun.waiting} experimental={isExperimentalSet(signSet)} />
          </div>
        )}
        <video ref={sync.prefetchRef} muted preload="auto" className="tm-viewer-prefetch" aria-hidden />

        {cue && (
          <div className="tm-viewer-caption" aria-live="off">
            <span>{cue.text}</span>
          </div>
        )}
      </div>

      <div className="tm-viewer-toolbar" role="toolbar" aria-label={t("subtitles.viewer.toolbar", "Player options")}>
        <Space wrap size={4}>
          {hasAvatar && (
            <span className="tm-viewer-source">
              <span className="tm-viewer-source-label">{t("subtitles.viewer.signing", "Signing")}</span>
              <Segmented
                size="small"
                value={source}
                onChange={chooseSource}
                options={sources.options.map((value) => ({
                  value,
                  label:
                    value === "signer"
                      ? t("subtitles.viewer.sourceSigner", "ASL signer")
                      : value === "avatar"
                        ? t("subtitles.viewer.sourceAvatar", "Avatar")
                        : t("subtitles.viewer.sourceOff", "Off"),
                }))}
                aria-label={t("subtitles.viewer.signing", "Signing")}
              />
            </span>
          )}
          {(signerOn || avatarOn) && (
            <>
              <Segmented
                size="small"
                value={layout.mode}
                onChange={(mode) => setLayout((l) => ({ ...l, mode, visible: true }))}
                options={[
                  { value: "pip", label: t("subtitles.viewer.pip", "Picture in picture") },
                  { value: "side", label: t("subtitles.viewer.side", "Side by side") },
                ]}
                aria-label={t("subtitles.viewer.layout", "Where the signer shows")}
              />
              {signerOn && (
              <Tooltip title={layout.visible ? t("subtitles.viewer.hideSigner", "Hide the signer") : t("subtitles.viewer.showSigner", "Show the signer")}>
                <Button
                  size="small"
                  icon={layout.visible ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                  aria-pressed={layout.visible}
                  onClick={() => setLayout((l) => ({ ...l, visible: !l.visible }))}
                >
                  {t("subtitles.viewer.signerBtn", "Signer")}
                </Button>
              </Tooltip>
              )}
              {!side && (
              <Select
                size="small"
                value={layout.size}
                onChange={(size) => setLayout((l) => ({ ...l, size }))}
                options={[
                  { value: "s", label: t("subtitles.viewer.small", "Small") },
                  { value: "m", label: t("subtitles.viewer.medium", "Medium") },
                  { value: "l", label: t("subtitles.viewer.large", "Large") },
                ]}
                aria-label={t("subtitles.viewer.size", "Signer size")}
                className="tm-viewer-select"
              />
              )}
              {!side && (
              <Tooltip title={t("subtitles.viewer.corner", "Move the signer to the next corner")}>
                <Button
                  size="small"
                  icon={<BorderOuterOutlined />}
                  onClick={() =>
                    setLayout((l) => ({ ...l, pos: null, corner: CORNERS[(CORNERS.indexOf(l.corner) + 1) % CORNERS.length] }))
                  }
                  aria-label={t("subtitles.viewer.corner", "Move the signer to the next corner")}
                />
              </Tooltip>
              )}
            </>
          )}
          {captions?.length > 0 && (
            <>
              <Button
                size="small"
                icon={<FontSizeOutlined />}
                aria-pressed={layout.captions}
                onClick={() => setLayout((l) => ({ ...l, captions: !l.captions }))}
              >
                {layout.captions ? t("subtitles.viewer.ccOn", "Captions on") : t("subtitles.viewer.ccOff", "Captions off")}
              </Button>
              {captions.length > 1 && (
                <Select
                  size="small"
                  value={language}
                  onChange={setLanguage}
                  options={captions.map((c) => ({ value: c.language, label: c.label || c.language }))}
                  aria-label={t("subtitles.viewer.ccLanguage", "Caption language")}
                  className="tm-viewer-select"
                />
              )}
            </>
          )}
        </Space>
        <Button
          size="small"
          icon={fullscreen ? <CompressOutlined /> : <ExpandOutlined />}
          onClick={toggleFullscreen}
          aria-label={fullscreen ? t("subtitles.viewer.exitFull", "Exit full screen") : t("subtitles.viewer.full", "Full screen")}
        >
          {fullscreen ? t("subtitles.viewer.exitFull", "Exit full screen") : t("subtitles.viewer.full", "Full screen")}
        </Button>
      </div>

      {avatarOn && (
        <div className="tm-viewer-avatar-notes">
          <SignSetPicker value={signSet} onChange={setSignSet} />
          <Checkbox
            checked={keepUp}
            onChange={(e) => {
              setKeepUp(e.target.checked);
              writePref(KEEP_UP_KEY, e.target.checked ? "1" : "0");
            }}
          >
            {t("subtitles.viewer.keepUp", "Pause the video when the avatar needs to catch up")}
          </Checkbox>
          {avatarRun.loadError && (
            <Alert
              className="tm-sub-gap"
              type="warning"
              showIcon
              message={t("subtitles.viewer.avatarLoadFailed", "The avatar couldn't load some of its signs, so it may skip parts of the video.")}
              description={avatarRun.loadError}
            />
          )}
          <Alert
            className="tm-sub-gap"
            type="info"
            showIcon
            message={t(
              "subtitles.viewer.avatarNote",
              "The avatar's signing is made by computer from the captions. It may contain mistakes, and words it doesn't know are fingerspelled."
            )}
            description={
              avatarTrack?.pending > 0
                ? t("subtitles.viewer.avatarPreparing", "Still preparing {{count}} of the captions for the avatar. They are added as soon as they're ready.", {
                    count: avatarTrack.pending,
                  })
                : avatarRun.loaded < avatarRun.toLoad
                  ? t("subtitles.viewer.avatarLoadingMoves", "Loading the avatar's signs: {{loaded}} of {{total}} captions ready.", {
                      loaded: avatarRun.loaded,
                      total: avatarRun.toLoad,
                    })
                  : undefined
            }
          />
        </div>
      )}
      {sync.signerError && <Alert className="tm-sub-gap" type="warning" showIcon message={t("subtitles.viewer.signerError", sync.signerError)} />}
      {preparing > 0 && (
        <Alert
          className="tm-sub-gap"
          type="info"
          showIcon
          message={t("subtitles.viewer.preparing", "New signing is being prepared. It appears here in a minute or two.")}
        />
      )}
      {shots.length === 0 && preparing === 0 && !signedInVideo && !avatarOn && (
        <Alert
          className="tm-sub-gap"
          type="info"
          showIcon
          message={t("subtitles.viewer.noSegments", "There's no signing in this recording yet.")}
          description={captions?.length ? t("subtitles.viewer.captionsOnly", "Text captions are shown.") : undefined}
          action={emptyAction}
        />
      )}
    </div>
  );
}

SubtitledVideoPlayer.propTypes = {
  videoId: PropTypes.string,
  shots: PropTypes.array.isRequired,
  captions: PropTypes.array,
  preparing: PropTypes.number,
  emptyAction: PropTypes.node,
  signedInVideo: PropTypes.bool,
  avatarTrack: PropTypes.object,
};
