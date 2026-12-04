import React, { Suspense, lazy } from "react";
import PropTypes from "prop-types";
import { Spin } from "antd";
import { useTranslation } from "react-i18next";
import ErrorBoundary from "../../../components/ErrorBoundary";
import useAvatarLook from "../../translator/avatar/useAvatarLook";

// three.js lives in these chunks; they load only when someone watches with the avatar.
const AvatarStage = lazy(() => import("../../translator/AvatarStage"));
const CharacterStage = lazy(() => import("../../translator/avatar/CharacterStage"));

/**
 * The signing avatar inside the video, where a recorded signer would be. It is always marked
 * "Avatar": computer-made signing is never presented as a person. Uses the character the viewer
 * chose on the Translate page.
 */
export default function AvatarOverlay({ avatar, waiting, experimental = false }) {
  const { t } = useTranslation();
  const { character, look } = useAvatarLook();
  const wireframe = character.kind === "wireframe";
  return (
    <div className="tm-viewer-avatar">
      <ErrorBoundary compact title={t("translator.avatarFailed", "The avatar couldn't be shown in this browser.")}>
        <Suspense
          fallback={
            <div className="tm-viewer-avatar-loading">
              <Spin size="small" />
            </div>
          }
        >
          {wireframe ? (
            <AvatarStage frame={avatar.frame} />
          ) : (
            <CharacterStage frame={avatar.frame} sample={avatar.sample} character={character} look={look} />
          )}
        </Suspense>
      </ErrorBoundary>
      <span className="tm-viewer-avatar-tag">
        {experimental ? t("subtitles.viewer.avatarTagExperimental", "Avatar · experimental signs") : t("subtitles.viewer.avatarTag", "Avatar")}
      </span>
      {avatar.label && (
        <span className="tm-viewer-avatar-word" aria-hidden>
          {avatar.label}
        </span>
      )}
      {waiting && (
        <span className="tm-viewer-avatar-wait" role="status">
          {waiting === "loading"
            ? t("subtitles.viewer.avatarLoading", "Getting the avatar ready…")
            : t("subtitles.viewer.avatarCatchingUp", "Waiting for the avatar…")}
        </span>
      )}
    </div>
  );
}

AvatarOverlay.propTypes = {
  avatar: PropTypes.shape({ frame: PropTypes.object, sample: PropTypes.func, label: PropTypes.string }).isRequired,
  waiting: PropTypes.oneOf([null, "loading", "catching-up"]),
  experimental: PropTypes.bool,
};
