import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Skeleton } from "antd";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getPlaces, getSets, keepPlace, recordPractice } from "./api";
import { placeIn, placeKeeper } from "./lessons";
import MirrorCamera from "./MirrorCamera";
import SignPlayer from "./SignPlayer";
import "./learn.css";

/** The last page: what the person said about their own signing. No score, no praise and no blame. */
function End({ words, said, onAgain, onStart }) {
  const { t } = useTranslation();
  const top = useRef(null);
  useEffect(() => {
    // The end is short: all of it is shown, with the lesson's name and the way back above it.
    top.current?.focus({ preventScroll: true });
    top.current?.closest(".lesson-page")?.scrollIntoView?.();
  }, []);
  const got = words.filter((w) => said[w.word] === "got_it").map((w) => w.word);
  const again = words.filter((w) => said[w.word] === "again");
  return (
    <section>
      <h2 ref={top} tabIndex={-1}>
        {t("learn.lessonEnd", "You are at the end of this lesson")}
      </h2>
      {got.length > 0 && (
        <p>
          {t("learn.lessonGot", "Signs you said you've got")}: {got.join(", ")}
        </p>
      )}
      {again.length > 0 && (
        <p>
          {t("learn.lessonAgain", "Signs you want to practice again")}: {again.map((w) => w.word).join(", ")}
        </p>
      )}
      <div className="lesson-controls">
        {again.length > 0 && (
          <Button type="primary" onClick={() => onAgain(again)}>
            {t("learn.lessonOnlyThese", "Go through these again")}
          </Button>
        )}
        <Button onClick={onStart}>{t("learn.lessonFromStart", "Start this lesson again")}</Button>
      </div>
    </section>
  );
}

End.propTypes = {
  words: PropTypes.array.isRequired,
  said: PropTypes.object.isRequired,
  onAgain: PropTypes.func.isRequired,
  onStart: PropTypes.func.isRequired,
};

/**
 * /learn/lesson/:lessonKey (Deaf-first WP19, flag lesson_player): a set of signs, one at a time. Going
 * on never needs an answer; saying how it went puts the sign in the practice that was there before.
 * The place is kept on the server at every step, and opening the page again goes on from there.
 */
export default function LessonPage() {
  const { t } = useTranslation();
  const { lessonKey } = useParams();
  const [set, setSet] = useState(undefined); // undefined: not read yet; null: no such lesson
  const [all, setAll] = useState([]); // the signs of the lesson that have a video
  const [round, setRound] = useState([]); // the ones gone through now: all, or those to practise again
  const [index, setIndex] = useState(0);
  const [said, setSaid] = useState({});
  const [error, setError] = useState(null); // the lesson could not be opened
  const [notSaved, setNotSaved] = useState(null); // what the person said about a sign was not kept
  const [placeLost, setPlaceLost] = useState(false);
  const [placeUnknown, setPlaceUnknown] = useState(false); // the server did not say where the person was
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const [view, setView] = useState({ speed: 1, mirror: false });
  const heading = useRef(null);
  const moved = useRef(false);
  const keep = useRef(null);
  if (!keep.current) keep.current = placeKeeper(({ key, word, finished }) => keepPlace(key, word, finished), (kept) => setPlaceLost(!kept));

  const load = useCallback(async () => {
    setError(null);
    try {
      // Not knowing the place is no reason not to show the lesson: it starts at the first sign.
      const [sets, places] = await Promise.all([getSets(), getPlaces().catch(() => null)]);
      const found = (sets.sets || []).find((s) => s.key === lessonKey) || null;
      const place = found ? placeIn(found, places?.items || []) : { words: [], index: 0 };
      setPlaceLost(false);
      setPlaceUnknown(!places);
      setAll(place.words);
      setRound(place.words);
      setIndex(place.index);
      setSaid({});
      setSet(found);
    } catch (err) {
      setError(err.status ? err.message : t("learn.noAnswer", "TalkMotion did not answer. Check your connection and try again."));
    }
  }, [lessonKey, t]);
  useEffect(() => {
    moved.current = false;
    setSet(undefined);
    load();
  }, [load]);

  const word = round[index];
  const whole = round === all; // practising some again does not move the place in the lesson
  useEffect(() => {
    if (!set || !whole || !all.length) return;
    // They may have been further on: opening the page must not put them back to the first sign.
    if (placeUnknown && !moved.current) return;
    const finished = index >= all.length;
    keep.current({ key: set.key, word: all[Math.min(index, all.length - 1)].word, finished });
  }, [set, whole, all, index, placeUnknown]);

  // After a step the keyboard and a screen reader are at the new sign.
  useEffect(() => {
    if (moved.current && word) heading.current?.focus();
  }, [index, round, word]);

  const go = (to) => {
    moved.current = true;
    setPlaceUnknown(false);
    setNotSaved(null);
    setIndex(to);
  };
  const start = (words) => {
    setRound(words);
    setSaid({});
    go(0);
  };
  const say = async (result) => {
    setBusy(true);
    setNotSaved(null);
    try {
      await recordPractice(word.word, result);
      setSaid((s) => ({ ...s, [word.word]: result }));
      go(index + 1);
    } catch (err) {
      setNotSaved(t("learn.notSaved", "That was not saved. Try again, or go on with Next."));
    } finally {
      setBusy(false);
    }
  };

  const back = (
    <p>
      <Link to="/learn">{t("learn.back", "Back to my signs")}</Link>
    </p>
  );
  if (error) {
    return (
      <div className="learn-page lesson-page">
        {back}
        <Alert type="warning" showIcon message={error} action={<Button onClick={load}>{t("learn.retry", "Try again")}</Button>} />
      </div>
    );
  }
  if (set === undefined) {
    return (
      <div className="learn-page lesson-page">
        <Skeleton active />
      </div>
    );
  }
  if (!set || !all.length) {
    return (
      <div className="learn-page lesson-page">
        {back}
        <h1>{set ? set.title : t("learn.noLesson", "This lesson is not there")}</h1>
        {set && <p>{t("learn.noVideos", "The sign videos are not available right now. Please try again later.")}</p>}
      </div>
    );
  }

  return (
    <div className="learn-page lesson-page">
      {back}
      <h1>{set.title}</h1>
      {placeUnknown && (
        <p role="status">{t("learn.placeUnknown", "TalkMotion could not find out where you were in this lesson, so it starts at the first sign. Your place is kept again once you go on.")}</p>
      )}
      {placeLost && (
        <p role="status">
          {t("learn.placeLost", "TalkMotion could not keep your place just now. You can go on; next time the lesson may start at an earlier sign.")}
        </p>
      )}
      {!word && <End words={round} said={said} onAgain={start} onStart={() => start(all)} />}
      {word && (
        <section aria-labelledby="lesson-sign">
          <p>{t("learn.signOf", { defaultValue: "Sign {{n}} of {{all}}", n: index + 1, all: round.length })}</p>
          <h2 id="lesson-sign" ref={heading} tabIndex={-1} className="lesson-word">
            {word.word}
          </h2>
          <SignPlayer key={word.word} url={word.videos[0].url} word={word.word} view={view} onView={setView}>
            {camera && <MirrorCamera />}
          </SignPlayer>
          <p className="learn-tip">{word.tip}</p>
          <div className="lesson-controls">
            <Button onClick={() => setCamera((on) => !on)} aria-pressed={camera}>
              {t("learn.showCamera", "Sign along with my camera")}
            </Button>
            {camera && <span>{t("learn.cameraStays", "Your camera picture stays on this device. Nothing is recorded or sent.")}</span>}
          </div>
          <h3>{t("learn.howDidItGo", "How did it go?")}</h3>
          <p>{t("learn.optional", "You decide; TalkMotion does not judge your signing. You can also just go on.")}</p>
          {notSaved && <p role="alert">{notSaved}</p>}
          <div className="lesson-controls">
            <Button onClick={() => say("got_it")} disabled={busy}>
              {t("learn.gotIt", "I've got it")}
            </Button>
            <Button onClick={() => say("again")} disabled={busy}>
              {t("learn.again", "Practice again")}
            </Button>
          </div>
          <div className="lesson-controls lesson-steps">
            <Button onClick={() => go(index - 1)} disabled={index === 0 || busy}>
              {t("learn.previous", "Previous sign")}
            </Button>
            <Button type="primary" onClick={() => go(index + 1)} disabled={busy}>
              {index + 1 < round.length ? t("learn.next", "Next sign") : t("learn.toEnd", "Finish the lesson")}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
