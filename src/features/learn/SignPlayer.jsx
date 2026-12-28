import React, { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Button, Radio, Switch } from "antd";
import { useTranslation } from "react-i18next";
import AccessibleModal from "../../components/accessibility/AccessibleModal";

/** Less movement was asked for, on the device or in TalkMotion's own settings. */
export const lessMotion = () =>
  document.documentElement.getAttribute("data-motion") === "on" ||
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** The video and the buttons under it. `view` is shared, so that a large picture is as slow as the small one was. */
function Stage({ url, label, view, onView, large, onLarge, largeButton, broken: brokenWords, children }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [broken, setBroken] = useState(false);
  const { speed, mirror } = view;
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = speed;
  }, [speed]);

  const press = () => {
    const video = ref.current;
    if (playing) {
      video.pause();
      return;
    }
    if (ended) video.currentTime = 0;
    // A browser may refuse to play; then the button simply still says Play.
    Promise.resolve(video.play()).catch(() => {});
  };
  let playText = t("learn.play", "Play");
  if (playing) playText = t("learn.pause", "Pause");
  else if (ended) playText = t("learn.playAgain", "Play again");

  if (broken) {
    return <p role="status">{brokenWords || t("learn.videoBroken", "This video cannot be played right now. You can go on to the next sign.")}</p>;
  }
  return (
    <div className={`lesson-player${large ? " lesson-player-large" : ""}`}>
      <div className="lesson-stage">
        <video
          ref={ref}
          className={`learn-video${mirror ? " learn-mirror" : ""}`}
          src={url}
          autoPlay={!lessMotion()}
          muted
          playsInline
          aria-label={label}
          onLoadedMetadata={(e) => {
            e.currentTarget.playbackRate = speed;
          }}
          onPlay={() => {
            setPlaying(true);
            setEnded(false);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setEnded(true);
          }}
          onError={() => setBroken(true)}
        />
        {children}
      </div>
      <div className="lesson-controls">
        <Button type="primary" onClick={press}>
          {playText}
        </Button>
        <Radio.Group
          value={speed}
          onChange={(e) => onView({ ...view, speed: e.target.value })}
          optionType="button"
          aria-label={t("learn.speed", "Speed")}
          options={[
            { label: t("learn.normal", "Normal"), value: 1 },
            { label: t("learn.slow", "Slow"), value: 0.5 },
            { label: t("learn.verySlow", "Very slow"), value: 0.25 },
          ]}
        />
        <label className="learn-switch">
          <Switch
            checked={mirror}
            onChange={(on) => onView({ ...view, mirror: on })}
            aria-label={t("learn.mirrorVideo", "Mirror the video")}
          />
          <span>{t("learn.mirrorVideo", "Mirror the video")}</span>
        </label>
        {!large && <Button ref={largeButton} onClick={onLarge}>{t("learn.large", "Large picture")}</Button>}
      </div>
    </div>
  );
}

Stage.propTypes = {
  url: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  view: PropTypes.shape({ speed: PropTypes.number, mirror: PropTypes.bool }).isRequired,
  onView: PropTypes.func.isRequired,
  large: PropTypes.bool,
  onLarge: PropTypes.func,
  largeButton: PropTypes.object,
  broken: PropTypes.string,
  children: PropTypes.node,
};

/**
 * One sign to watch. It plays once when it opens (not when the person asked for less movement) and
 * then waits: "Play again" is a press, and nothing moves for longer than the sign takes. The large
 * picture is a window of the page and not the browser's full screen, which an iPhone gives only to
 * its own player, without these buttons.
 * `children`: what stands beside the video, the person's own camera. `word`: null while it is a
 * question which sign this is (the games, WP20): then nothing here says it. `broken`: what to say
 * when the video cannot be played, where the way on is another one than in a lesson.
 */
export default function SignPlayer({ url, word = null, view, onView, broken, children }) {
  const { t } = useTranslation();
  const [large, setLarge] = useState(false);
  const largeButton = useRef(null);
  const label = word ? t("learn.signVideoOf", { defaultValue: "Sign video: {{word}}", word }) : t("learn.signVideo", "Sign video");
  return (
    <>
      {/* one video at a time: the small one is not kept running behind the large one */}
      {!large && (
        <Stage key={url} url={url} label={label} view={view} onView={onView} onLarge={() => setLarge(true)} largeButton={largeButton} broken={broken}>
          {children}
        </Stage>
      )}
      <AccessibleModal
        open={large}
        onClose={() => setLarge(false)}
        // the button that opened it was not on the page meanwhile, so the window cannot go back to it itself
        afterClose={() => largeButton.current?.focus()}
        title={word || label}
        dirty={false}
        footer={null}
        destroyOnClose
        width="100vw"
        className="lesson-large"
      >
        <Stage url={url} label={label} view={view} onView={onView} large broken={broken} />
      </AccessibleModal>
    </>
  );
}

SignPlayer.propTypes = {
  url: PropTypes.string.isRequired,
  word: PropTypes.string,
  view: Stage.propTypes.view,
  onView: PropTypes.func.isRequired,
  broken: PropTypes.string,
  children: PropTypes.node,
};
