import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Skeleton } from "antd";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getSets } from "../learn/api";
import SignPlayer from "../learn/SignPlayer";
import LibraryReport from "../signDictionary/LibraryReport";
import SpellStage from "./SpellStage";
import { gameById } from "./games";
import { shuffled } from "./rounds";
import "../learn/learn.css";
import "./games.css";

/**
 * /learn/games/:gameId (Deaf-first WP20, flag games): something is shown, and the person says what it
 * is, when they are ready. "Show me" is always there and is not a mistake. There is no clock, no
 * score and no streak, and nothing is sent or kept: the page forgets it all when it is closed.
 */
export default function GamePage() {
  const { t } = useTranslation();
  const game = gameById(useParams().gameId);
  const [sets, setSets] = useState(null);
  const [error, setError] = useState(null);
  const [rounds, setRounds] = useState([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState(null); // null: not yet; { chose: a word, or null for "show me" }
  const [missed, setMissed] = useState([]); // the rounds to look at again, if the person wants to
  const [view, setView] = useState({ speed: 1, mirror: false });
  const [spelling, setSpelling] = useState(0.5);
  const heading = useRef(null);
  const told = useRef(null);
  const moved = useRef(false);

  const begin = useCallback((next) => {
    setRounds(next);
    setIndex(0);
    setAnswer(null);
    setMissed([]);
  }, []);
  const load = useCallback(async () => {
    setError(null);
    try {
      const all = (await getSets()).sets || [];
      begin(game.rounds(all));
      setSets(all);
    } catch (err) {
      setError(err.status ? err.message : t("learn.noAnswer", "TalkMotion did not answer. Check your connection and try again."));
    }
  }, [begin, game, t]);
  useEffect(() => {
    moved.current = false;
    setSets(null);
    if (game) load();
  }, [game, load]);

  // The button that was pressed is gone after a step: the keyboard and a screen reader go to what came.
  useEffect(() => {
    if (moved.current) (answer ? told : heading).current?.focus();
  }, [answer, index, rounds]);

  const say = (chose) => {
    moved.current = true;
    setAnswer({ chose });
    if (chose !== rounds[index].word) setMissed((m) => [...m, rounds[index]]);
  };
  const go = (to) => {
    moved.current = true;
    setAnswer(null);
    setIndex(to);
  };
  const again = (next) => {
    moved.current = true;
    begin(next);
  };

  const back = (
    <p>
      <Link to="/learn/games">{t("games.back", "Back to the games")}</Link>
    </p>
  );
  let body;
  const now = rounds[index];
  if (!game) {
    return (
      <div className="learn-page lesson-page">
        {back}
        <h1>{t("games.noGame", "This game is not there")}</h1>
      </div>
    );
  }
  if (error) {
    body = <Alert type="warning" showIcon message={error} action={<Button onClick={load}>{t("learn.retry", "Try again")}</Button>} />;
  } else if (!sets) {
    body = <Skeleton active />;
  } else if (!rounds.length) {
    body = <p>{t("games.notEnough", "There are not enough signs for this game right now. Please try again later.")}</p>;
  } else if (!now) {
    body = (
      <section>
        <h2 ref={heading} tabIndex={-1}>
          {t("games.end", "That was the last one")}
        </h2>
        {missed.length > 0 && (
          <p>
            {t("games.lookAgain", "You may want to look at these again")}: {missed.map((r) => r.word).join(", ")}
          </p>
        )}
        <div className="lesson-controls">
          {missed.length > 0 && (
            <Button type="primary" onClick={() => again(shuffled(missed))}>
              {t("games.onlyThese", "Go through these again")}
            </Button>
          )}
          <Button type={missed.length ? "default" : "primary"} onClick={() => again(game.rounds(sets))}>
            {t("games.more", "Play with other signs")}
          </Button>
        </div>
      </section>
    );
  } else {
    const spelled = game.id === "read-the-spelling";
    body = (
      <section aria-labelledby="game-question">
        <h2 id="game-question" ref={heading} tabIndex={-1}>
          {game.question(t)}
        </h2>
        {spelled ? (
          <SpellStage key={index} word={now.word} speed={spelling} onSpeed={setSpelling} />
        ) : (
          <>
            <SignPlayer
              key={index}
              url={now.url}
              word={answer ? now.word : null}
              view={view}
              onView={setView}
              broken={
                answer
                  ? t("games.videoBrokenAfter", "This video cannot be played right now.")
                  : t("games.videoBroken", "This video cannot be played right now. Press “I'm not sure: show me” to see the word and go on.")
              }
            />
            <p>{t("games.videoLabel", "A video from TalkMotion's library. No sign reviewer has checked it, so it may be wrong.")}</p>
            {/* only with the answer: before it, the button would say which word this is */}
            {answer && <LibraryReport key={now.word} word={now.word} video={now.url} />}
          </>
        )}
        {!answer && (
          <>
            <div className="game-choices" role="group" aria-labelledby="game-question">
              {now.choices.map((word) => (
                <Button key={word} onClick={() => say(word)}>
                  {word}
                </Button>
              ))}
            </div>
            <div className="lesson-controls">
              <Button type="text" onClick={() => say(null)}>
                {t("games.showMe", "I'm not sure: show me")}
              </Button>
            </div>
          </>
        )}
        {answer && (
          <>
            <p ref={told} tabIndex={-1} className="game-told">
              {answer.chose === now.word
                ? t("games.yes", { defaultValue: "Yes, this is: {{word}}", word: now.word })
                : t("games.itIs", { defaultValue: "This is: {{word}}", word: now.word })}
              {answer.chose && answer.chose !== now.word && ` ${t("games.youChose", { defaultValue: "(you chose: {{word}})", word: answer.chose })}`}
              {spelled && <span className="game-letters">{[...now.word].join(" - ").toUpperCase()}</span>}
            </p>
            <div className="lesson-controls">
              <Button type="primary" onClick={() => go(index + 1)}>
                {index + 1 < rounds.length ? t("games.next", "Next") : t("games.finish", "Finish")}
              </Button>
              {index + 1 < rounds.length && <Button onClick={() => go(rounds.length)}>{t("games.stopHere", "Stop here")}</Button>}
            </div>
          </>
        )}
      </section>
    );
  }
  return (
    <div className="learn-page lesson-page">
      {back}
      <h1>{game.name(t)}</h1>
      {body}
    </div>
  );
}
