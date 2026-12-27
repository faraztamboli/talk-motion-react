import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Button, Radio, Spin } from "antd";
import { useTranslation } from "react-i18next";
import ErrorBoundary from "../../components/ErrorBoundary";
import AvatarReport from "../signDictionary/AvatarReport";
import useAvatarLook from "../translator/avatar/useAvatarLook";
import useAvatarQueue from "../translator/useAvatarQueue";
import { loadPoseBook } from "../videoSubtitles/viewer/avatarPoseBook";
import { lessMotion } from "../learn/SignPlayer";
import { letterMoves } from "./rounds";
import "../translator/translator.css";

const AvatarStage = lazy(() => import("../translator/AvatarStage"));
const CharacterStage = lazy(() => import("../translator/avatar/CharacterStage"));

/**
 * The avatar spells a word, once, and again on a press. It never shows the letters it is at: that is
 * the question. Slow is where it starts, because a fluent signer's pace is no place to begin.
 */
export default function SpellStage({ word, speed, onSpeed }) {
  const { t } = useTranslation();
  const { enqueue, stop, playing, frame, sample } = useAvatarQueue({ speed });
  const { character, look } = useAvatarLook();
  const [state, setState] = useState("loading"); // loading | ready | none
  const moves = useRef(null);

  const spell = useCallback(() => {
    stop();
    enqueue(moves.current);
  }, [enqueue, stop]);

  const load = useCallback(async () => {
    setState("loading");
    moves.current = letterMoves(await loadPoseBook(), word);
    setState(moves.current ? "ready" : "none");
  }, [word]);
  useEffect(() => {
    load();
    return stop;
  }, [load, stop]);
  useEffect(() => {
    if (state === "ready" && !lessMotion()) spell();
  }, [state, spell]);

  return (
    <div className="lesson-player">
      <div className="tm-tr-stage tm-tr-stage-avatar game-stage">
        <ErrorBoundary compact title={t("translator.avatarFailed", "The avatar couldn't be shown in this browser.")}>
          <Suspense fallback={<Spin />}>
            {character.kind === "wireframe" ? <AvatarStage frame={frame} /> : <CharacterStage frame={frame} sample={sample} character={character} look={look} />}
          </Suspense>
        </ErrorBoundary>
      </div>
      <p>{t("games.avatarLabel", "Avatar signing: computer-made, may contain mistakes. No sign reviewer has checked its letters.")}</p>
      {state === "none" && (
        <p role="alert">
          {t("games.noLetters", "The avatar's letters could not be loaded.")} <Button onClick={load}>{t("learn.retry", "Try again")}</Button>
        </p>
      )}
      <div className="lesson-controls">
        <Button type="primary" onClick={playing ? stop : spell} disabled={state !== "ready"}>
          {playing ? t("games.stopSpelling", "Stop") : t("games.spell", "Spell the word")}
        </Button>
        <Radio.Group
          value={speed}
          onChange={(e) => onSpeed(e.target.value)}
          optionType="button"
          aria-label={t("learn.speed", "Speed")}
          options={[
            { label: t("learn.normal", "Normal"), value: 1 },
            { label: t("learn.slow", "Slow"), value: 0.5 },
            { label: t("learn.verySlow", "Very slow"), value: 0.25 },
          ]}
        />
      </div>
      <AvatarReport />
    </div>
  );
}

SpellStage.propTypes = {
  word: PropTypes.string.isRequired,
  speed: PropTypes.number.isRequired,
  onSpeed: PropTypes.func.isRequired,
};
