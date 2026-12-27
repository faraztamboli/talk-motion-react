import React, { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { Button } from "antd";
import { useTranslation } from "react-i18next";
import "./signInput.css";

/**
 * "I didn't recognise that" (Deaf-first WP16, flag sign_screen; TM-SIGN-001).
 *
 * A sign that was not recognised keeps its place in the sentence (sentence.js), because a sentence
 * that lost its NOT says the opposite. This says so in words, for the first such sign, and offers
 * the three ways on: one of the close guesses, signing it again in the same place, or leaving it
 * out. The guesses are questions, never answers: nothing is put in unless it is chosen.
 */
export default function UnknownSign({ words, againId = null, waiting = false, cameIn = false, cameInSaid = false, cameraOn, onChoose, onAgain, onRemove }) {
  const { t } = useTranslation();
  const unknown = words.filter((w) => w.status === "unknown");
  const first = unknown[0];
  const again = first ? againId === first.id : false;
  const place = first ? words.indexOf(first) : -1;
  // Which one is meant, by the words beside it: "sign 3" is hard to count to while signing.
  const before = place > 0 ? words[place - 1].word : null;
  const after = place >= 0 && place < words.length - 1 ? words[place + 1].word : null;
  const where = before
    ? t("signInput.unknownAfter", "It comes after “{{word}}”.", { word: before })
    : after
    ? t("signInput.unknownBefore", "It comes before “{{word}}”.", { word: after })
    : null;

  // The button that was pressed goes away with its question. The keyboard goes to the next question,
  // or stays at this place in the page when there is none, instead of back to the top.
  const status = useRef(null);
  const question = useRef(null);
  const decided = useRef(false);
  const firstId = first?.id;
  useEffect(() => {
    if (!decided.current) return;
    decided.current = false;
    if (question.current) question.current.focus();
    else status.current?.focus({ preventScroll: true });
  }, [firstId]);
  const decide = (run) => () => {
    decided.current = true;
    run();
  };

  // The live region is always there: one that comes with its words is not read out everywhere. It is
  // empty while a sign is made again, so that a second miss is read out like the first.
  return (
    <>
      <span className="tm-visually-hidden" role="status" tabIndex={-1} ref={status}>
        {first && !again ? t("signInput.unknownSaid", "{{count}} not recognised. The sentence waits for you.", { count: unknown.length }) : ""}
      </span>
      {first && (
        <section className="tm-si-unknown" tabIndex={-1} ref={question} aria-label={t("signInput.unknownRegion", "A sign that was not recognised")}>
          <p className="tm-si-unknown__title">
            {unknown.length > 1
              ? t("signInput.unknownMany", "I didn't recognise {{count}} signs. This is the first.", { count: unknown.length })
              : t("signInput.unknownOne", "I didn't recognise that sign.")}
          </p>
          <p>
            {where} {t("signInput.unknownWaits", "The sentence is not sent by itself while a sign is missing.")}
          </p>
          {again && (
            <p>
              {waiting
                ? t("signInput.unknownAgainStill", "Hold your hands still for a moment, then sign it.")
                : cameIn
                ? t("signInput.unknownAgainCameIn", "I only saw your hand come into the picture. Hold it still there for a moment, then sign.")
                : t("signInput.unknownAgainNow", "Sign it now. It goes in the same place.")}
            </p>
          )}
          {/* The words above stay the same when it happens again; this is read out each time. */}
          {again && (
            <span className="tm-visually-hidden" role="status">
              {!waiting && cameInSaid
                ? t("signInput.unknownAgainNotRead", "That was not read as a sign. Hold your hand still in the picture for a moment, then sign.")
                : ""}
            </span>
          )}
          {!again && first.alternatives.length > 0 && <p id="tm-si-guesses">{t("signInput.unknownGuess", "Was it one of these? They are guesses.")}</p>}
          {!again && first.alternatives.length > 0 && (
            <div className="tm-si-unknown__choices" role="group" aria-labelledby="tm-si-guesses">
              {first.alternatives.map((alt) => (
                <Button key={alt.word} onClick={decide(() => onChoose(first.id, alt.word))}>
                  {alt.word}
                </Button>
              ))}
            </div>
          )}
          <div className="tm-si-unknown__choices">
            {cameraOn && (
              <Button type={again ? "default" : "primary"} onClick={() => onAgain(first.id)}>
                {again ? t("signInput.unknownNotAgain", "Don't sign it again") : t("signInput.unknownAgain", "Sign it again")}
              </Button>
            )}
            <Button onClick={decide(() => onRemove(first.id))}>{t("signInput.unknownRemove", "Leave it out")}</Button>
          </div>
        </section>
      )}
    </>
  );
}

UnknownSign.propTypes = {
  words: PropTypes.array.isRequired,
  againId: PropTypes.number,
  waiting: PropTypes.bool, // the hand is still coming back from the button
  cameIn: PropTypes.bool, // it came back, and nothing else was seen
  cameInSaid: PropTypes.bool, // ... and the hands have not moved since
  cameraOn: PropTypes.bool,
  onChoose: PropTypes.func.isRequired,
  onAgain: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
};
