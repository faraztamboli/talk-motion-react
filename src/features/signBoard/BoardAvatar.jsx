import React, { Suspense, lazy, useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { Spin } from "antd";
import { useTranslation } from "react-i18next";
import ErrorBoundary from "../../components/ErrorBoundary";
import useAvatarQueue from "../translator/useAvatarQueue";
import useAvatarLook from "../translator/avatar/useAvatarLook";

const AvatarStage = lazy(() => import("../translator/AvatarStage"));
const CharacterStage = lazy(() => import("../translator/avatar/CharacterStage"));

const PAUSE_MS = 900;

/**
 * The avatar signing one sign over and over (with a short pause), so an expert can judge it.
 * Uses the character chosen on the Translate page.
 */
export default function BoardAvatar({ item, caption, tag }) {
  const { t } = useTranslation();
  const avatar = useAvatarQueue();
  const { character, look } = useAvatarLook();
  const timer = useRef(null);
  const { enqueue, stop, playing } = avatar;

  useEffect(() => {
    stop();
    if (item?.frames?.length) enqueue([item]);
    return () => {
      clearTimeout(timer.current);
      stop();
    };
  }, [item, enqueue, stop]);

  // Loop: when the sign ends, play it again after a pause.
  useEffect(() => {
    if (playing || !item?.frames?.length) return undefined;
    timer.current = setTimeout(() => enqueue([item]), PAUSE_MS);
    return () => clearTimeout(timer.current);
  }, [playing, item, enqueue]);

  return (
    <figure className="tm-board-avatar">
      <div className="tm-board-avatar-stage">
        <ErrorBoundary compact title={t("translator.avatarFailed", "The avatar couldn't be shown in this browser.")}>
          <Suspense fallback={<Spin className="tm-board-avatar-spin" />}>
            {character.kind === "wireframe" ? (
              <AvatarStage frame={avatar.frame} />
            ) : (
              <CharacterStage frame={avatar.frame} sample={avatar.sample} character={character} look={look} />
            )}
          </Suspense>
        </ErrorBoundary>
        {tag && <span className="tm-board-avatar-tag">{tag}</span>}
      </div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

BoardAvatar.propTypes = {
  item: PropTypes.shape({ frames: PropTypes.array, fps: PropTypes.number, mirrored: PropTypes.bool }),
  caption: PropTypes.node,
  tag: PropTypes.node,
};
