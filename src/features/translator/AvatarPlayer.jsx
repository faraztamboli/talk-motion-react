import React, { Suspense, lazy, useRef } from "react";
import PropTypes from "prop-types";
import { Button, Spin, Tooltip } from "antd";
import { MdFullscreen, MdFullscreenExit, MdReplay, MdStop } from "react-icons/md";
import { useTranslation } from "react-i18next";
import ErrorBoundary from "../../components/ErrorBoundary";
import { FillScreenExit, useFullscreen } from "./SignVideoPlayer";
import CharacterPicker from "./avatar/CharacterPicker";
import SignSetPicker from "./avatar/SignSetPicker";
import useAvatarLook from "./avatar/useAvatarLook";

// three.js lives in this chunk; it loads only when someone picks the avatar.
const AvatarStage = lazy(() => import("./AvatarStage"));
const CharacterStage = lazy(() => import("./avatar/CharacterStage"));

/**
 * The signing avatar (useAvatarQueue) with stop, replay and full screen. `compact` leaves out the
 * character, look and sign-set choices (the ones made on the Translate page still apply) and the
 * "Signing: …" line, for small spaces such as Conversation Mode.
 */
export default function AvatarPlayer({ avatar, onReplay, canReplay, placeholder, signSet, onSignSet, compact = false }) {
  const { t } = useTranslation();
  const stageRef = useRef(null);
  const fs = useFullscreen(stageRef);
  const { character, look, skeleton, chooseCharacter, setPart, resetLook, setSkeleton } = useAvatarLook();
  const wireframe = character.kind === "wireframe";
  return (
    <div className="tm-tr-player">
      <div ref={stageRef} className={`tm-tr-stage tm-tr-stage-avatar ${fs.active ? "tm-tr-stage-full" : ""} ${fs.fallback ? "tm-fill-screen" : ""}`}>
        <FillScreenExit fs={fs} />
        <ErrorBoundary compact title={t("translator.avatarFailed", "The avatar couldn't be shown in this browser.")}>
          <Suspense
            fallback={
              <div className="tm-tr-stage-placeholder">
                <Spin /> {t("translator.avatarLoading", "Loading the avatar…")}
              </div>
            }
          >
            {wireframe ? <AvatarStage frame={avatar.frame} /> : <CharacterStage frame={avatar.frame} sample={avatar.sample} character={character} look={look} />}
            {!wireframe && skeleton && (
              <div className="tm-tr-skeleton-inset" aria-hidden="true">
                <AvatarStage frame={avatar.frame} />
              </div>
            )}
          </Suspense>
        </ErrorBoundary>
        {/* At the bottom, like the word captions: centred, it was drawn across the character */}
        {!avatar.playing && !avatar.frame && placeholder && <div className="tm-tr-stage-hint">{placeholder}</div>}
        {avatar.label && (
          <div className="tm-tr-stage-caption" aria-hidden>
            {avatar.label}
          </div>
        )}
      </div>
      <div className="tm-tr-player-bar">
        <Tooltip title={t("translator.stopSigns", "Stop signing")}>
          <Button size="small" onClick={avatar.stop} disabled={!avatar.playing} icon={<MdStop aria-hidden />} aria-label={t("translator.stopSigns", "Stop signing")} />
        </Tooltip>
        <Tooltip title={t("translator.replay", "Replay the last sentence")}>
          <Button size="small" onClick={onReplay} disabled={!canReplay} icon={<MdReplay aria-hidden />} aria-label={t("translator.replay", "Replay the last sentence")} />
        </Tooltip>
        {fs.supported && (
          <Tooltip title={fs.active ? t("translator.exitFullscreen", "Exit full screen") : t("translator.fullscreen", "Full screen")}>
            <Button
              size="small"
              onClick={fs.toggle}
              icon={fs.active ? <MdFullscreenExit aria-hidden /> : <MdFullscreen aria-hidden />}
              aria-label={fs.active ? t("translator.exitFullscreen", "Exit full screen") : t("translator.fullscreen", "Full screen")}
            />
          </Tooltip>
        )}
      </div>
      {!compact && (
      <CharacterPicker
        character={character}
        look={look}
        skeleton={skeleton}
        onCharacter={chooseCharacter}
        onPart={setPart}
        onReset={resetLook}
        onSkeleton={setSkeleton}
      />
      )}
      {!compact && onSignSet && <SignSetPicker value={signSet} onChange={onSignSet} />}
      {!compact && avatar.label && (
        <p className="tm-tr-muted" aria-live="polite">
          {t("translator.nowSigning", "Signing")}: <strong>{avatar.label}</strong>
        </p>
      )}
    </div>
  );
}

AvatarPlayer.propTypes = {
  avatar: PropTypes.object.isRequired,
  onReplay: PropTypes.func,
  canReplay: PropTypes.bool,
  placeholder: PropTypes.node,
  signSet: PropTypes.string,
  onSignSet: PropTypes.func,
  compact: PropTypes.bool,
};
