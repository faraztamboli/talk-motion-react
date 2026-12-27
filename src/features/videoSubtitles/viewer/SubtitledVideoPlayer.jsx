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
import useFullscreen from "../../../hooks/useFullscreen";
import useSignerSync from "./useSignerSync";
import useAvatarTrack from "./useAvatarTrack";
import AvatarOverlay from "./AvatarOverlay";
import SignSetPicker from "../../translator/avatar/SignSetPicker";
import { isExperimentalSet, useSignSet } from "../../translator/avatar/signSets";
import { avatarTrackUsable, signingSources } from "./avatarTrack";
import { findCueIndexAt } from "../captions/cueOps";
import { useFlag } from "../../../hooks/useFlag";
import AvatarReport from "../../signDictionary/AvatarReport";
import usePreferences, { setPreference } from "../../preferences/store";

const LAYOUT_KEY = "tm_signer_layout";
const SIZES = { s: 22, m: 32, l: 44 }; // % of the video's width
const CORNERS = ["br", "bl", "tl", "tr"];
const MODES = ["pip", "side"];
const SOURCE_KEY = "tm_signing_source";
// With preferences, where the signer was dragged stays on this device only (screens differ).
const POS_KEY = "tm_signer_pos";
const KEY_STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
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

function readPos() {
  try {
    const pos = JSON.parse(localStorage.getItem(POS_KEY) || "null");
    return pos && Number.isFinite(pos.x) && Number.isFinite(pos.y) ? pos : null;
  } catch {
    return null;
  }
}

function savePos(pos) {
  try {
    if (pos) localStorage.setItem(POS_KEY, JSON.stringify(pos));
    else localStorage.removeItem(POS_KEY);
  } catch {
    // this visit only
  }
}

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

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
 * With the preferences flag: the signer window, captions, the signing source and keep-up come
 * from the person's preferences (the same on every device), caption size and position apply to
 * the captions here, and the signer can be moved with the arrow keys as well as by dragging
 * (Shift for small steps, Home for its corner again).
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
  const prefsOn = useFlag("preferences");
  const [userPrefs] = usePreferences();
  const a = userPrefs.accessibility;
  const [legacyChosen, setChosen] = useState(() => readPref(SOURCE_KEY, null));
  const chosen = prefsOn ? a.playback.signing : legacyChosen;
  const sources = signingSources({ hasSigner, hasAvatar, saved: chosen });
  // Without the avatar there is nothing to choose: the recorded signer shows, as before.
  const source = hasAvatar ? sources.initial : hasSigner ? "signer" : "off";
  const chooseSource = (next) => {
    if (prefsOn) {
      setPreference("accessibility.playback.signing", next);
      return;
    }
    setChosen(next);
    writePref(SOURCE_KEY, next);
  };
  const [legacyKeepUp, setKeepUp] = useState(() => readPref(KEEP_UP_KEY, "1") !== "0");
  const keepUp = prefsOn ? a.playback.avatar_keep_up : legacyKeepUp;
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
  const [legacyLayout, setLegacyLayout] = useState(loadLayout);
  const [prefPos, setPrefPos] = useState(readPos);
  const layout = prefsOn ? { ...a.signer_window, captions: a.captions_on_videos, pos: prefPos } : legacyLayout;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [language, setLanguage] = useState(captions?.[0]?.language || null);
  const drag = useRef(null);

  // One setter for both: preferences keep the window and captions, this device keeps the position.
  const setLayout = useCallback(
    (update) => {
      if (!prefsOn) {
        setLegacyLayout(update);
        return;
      }
      const before = layoutRef.current;
      const next = typeof update === "function" ? update(before) : update;
      const { mode, size, corner, visible } = next;
      if (mode !== before.mode || size !== before.size || corner !== before.corner || visible !== before.visible) {
        setPreference("accessibility.signer_window", { mode, size, corner, visible });
      }
      if (next.captions !== before.captions) setPreference("accessibility.captions_on_videos", next.captions);
      if (next.pos !== before.pos) {
        setPrefPos(next.pos);
        layoutRef.current = { ...layoutRef.current, pos: next.pos };
      }
    },
    [prefsOn]
  );

  useEffect(() => {
    if (!prefsOn) saveLayout(legacyLayout);
  }, [legacyLayout, prefsOn]);
  useEffect(() => {
    if (prefsOn && !drag.current) savePos(prefPos);
  }, [prefPos, prefsOn]);
  useEffect(() => {
    if (!captions?.some((c) => c.language === language)) setLanguage(captions?.[0]?.language || null);
  }, [captions, language]);

  // Real full screen, or (iPhone) the player fills the window; its toolbar stays inside.
  const fs = useFullscreen(wrapRef);
  const fullscreen = fs.active;
  const toggleFullscreen = fs.toggle;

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
  }, [setLayout]);

  const onPointerUp = useCallback(() => {
    drag.current = null;
    if (prefsOn) savePos(layoutRef.current.pos);
  }, [prefsOn]);

  // The keyboard way to move it (preferences flag): arrows move 5% (Shift: 1%), Home puts it
  // back in its corner. Picture in picture only; side by side has nothing to move.
  const onSignerKeyDown = useCallback(
    (event) => {
      if (side) return;
      if (event.key === "Home") {
        event.preventDefault();
        setLayout((l) => ({ ...l, pos: null }));
        return;
      }
      const step = KEY_STEPS[event.key];
      if (!step) return;
      event.preventDefault();
      const box = wrapRef.current?.getBoundingClientRect();
      const el = event.currentTarget.getBoundingClientRect();
      if (!box || !box.width || !box.height) return;
      const amount = event.shiftKey ? 1 : 5;
      const maxX = Math.max(0, 100 - (el.width / box.width) * 100);
      const maxY = Math.max(0, 100 - (el.height / box.height) * 100);
      const from = layoutRef.current.pos || {
        x: ((el.left - box.left) / box.width) * 100,
        y: ((el.top - box.top) / box.height) * 100,
      };
      const pos = { x: clamp(from.x + step[0] * amount, 0, maxX), y: clamp(from.y + step[1] * amount, 0, maxY) };
      setLayout((l) => ({ ...l, pos }));
    },
    [side, setLayout]
  );
  const keyboardMove = prefsOn && !side;
  const moveHint = t(
    "subtitles.viewer.moveKeys",
    "Drag it, or use the arrow keys, to move it; Home puts it back in its corner"
  );

  const signerStyle = side
    ? undefined
    : layout.pos
      ? { width: `${SIZES[layout.size]}%`, left: `${layout.pos.x}%`, top: `${layout.pos.y}%` }
      : { width: `${SIZES[layout.size]}%` };

  if (!videoId) {
    return <Alert type="error" showIcon message={t("subtitles.viewer.noVideo", "This recording has no YouTube video.")} />;
  }

  return (
    <div
      className={`tm-viewer ${fullscreen ? "is-fullscreen" : ""} ${fs.fallback ? "tm-fill-screen" : ""} ${side && overlayShown ? "is-side" : ""}`}
      ref={wrapRef}
      data-caption-size={prefsOn && a.caption_size ? a.caption_size : undefined}
      data-caption-position={prefsOn && a.caption_position !== "bottom" ? a.caption_position : undefined}
    >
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
            onKeyDown={keyboardMove ? onSignerKeyDown : undefined}
            tabIndex={keyboardMove ? 0 : undefined}
            role="group"
            aria-label={
              keyboardMove
                ? `${t("subtitles.viewer.signerName", "Sign-language interpreter")}. ${moveHint}`
                : t("subtitles.viewer.signer", "Sign-language interpreter (drag to move)")
            }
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
            onKeyDown={keyboardMove ? onSignerKeyDown : undefined}
            tabIndex={keyboardMove ? 0 : undefined}
            role="group"
            aria-label={
              keyboardMove
                ? `${t("subtitles.viewer.avatarName", "Signing avatar, made by computer from the captions")}. ${moveHint}`
                : t("subtitles.viewer.avatarGroup", "Signing avatar, made by computer from the captions (drag to move)")
            }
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
              if (prefsOn) {
                setPreference("accessibility.playback.avatar_keep_up", e.target.checked);
                return;
              }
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
          <AvatarReport />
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
