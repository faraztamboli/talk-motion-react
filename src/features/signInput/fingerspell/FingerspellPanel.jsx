import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { ReactReduxContext } from "react-redux";
import PropTypes from "prop-types";
import { Alert, Button, Tag, Typography } from "antd";
import { DownloadOutlined, UndoOutlined } from "@ant-design/icons";
import { MdSend, MdVideocam, MdVideocamOff } from "react-icons/md";
import { useTranslation } from "react-i18next";
import LandmarkerView from "../../landmarks/LandmarkerView";
import useLandmarker from "../../landmarks/useLandmarker";
import useFingerspellRecognizer from "./useFingerspellRecognizer";
import { createRecorder, downloadJson } from "./recording";

/**
 * Spell words letter by letter with the on-device model. Each word (hand lowered) becomes a chip;
 * the conversation's language layer offers completions for it, and tapping one replaces the word.
 * "Done spelling" hands the words to the tray as a draft:
 *   onDraft(text, { spelled, modelVersion, confidence, recognizeMs })
 * where `spelled` is what the model read before any completion was chosen.
 *
 * completeWord(letters) resolves to a list of words, or null when the language layer is off.
 *
 * Platform admins also get "Save recording": the hand points the model was given and what it read,
 * saved to their own device for replaying a misreading offline (see ./recording.js).
 */
export default function FingerspellPanel({ model, onDraft, completeWord, recognizer = useFingerspellRecognizer, canRecord }) {
  const { t } = useTranslation();
  // Read without useSelector so the panel also renders outside a Redux provider.
  const store = useContext(ReactReduxContext)?.store;
  const recording = canRecord ?? Boolean(store?.getState()?.apiAuth?.user?.is_platform_admin);
  const recorderRef = useRef(null);
  if (recording && !recorderRef.current) recorderRef.current = createRecorder();
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  // The ref is the source of truth so "Done spelling" sees a word that was read a moment ago,
  // before React re-renders; state mirrors it for display.
  const [words, setWordsState] = useState([]); // { text, spelled, confidence, recognizeMs, options }
  const wordsRef = useRef([]);
  const setWords = useCallback((update) => {
    wordsRef.current = typeof update === "function" ? update(wordsRef.current) : update;
    setWordsState(wordsRef.current);
  }, []);
  const completeRef = useRef(completeWord);
  completeRef.current = completeWord;

  const onWord = useCallback((word) => {
    recorderRef.current?.addWord(word);
    const letters = Array.isArray(word.confidences) ? word.confidences.filter((c) => typeof c === "number") : [];
    const entry = {
      text: word.text,
      spelled: word.text,
      confidence: word.confidence,
      // A word is only as sure as its least clear letter.
      minConfidence: letters.length ? Math.min(...letters) : word.confidence,
      recognizeMs: word.recognizeMs,
      modelVersion: word.modelVersion,
      options: [],
    };
    setWords((ws) => [...ws, entry]);
    const ask = completeRef.current?.(word.text);
    if (ask && typeof ask.then === "function") {
      ask.then(
        (options) => {
          const picks = (options || []).filter((o) => o && o.toLowerCase() !== word.text.toLowerCase()).slice(0, 3);
          if (picks.length) setWords((ws) => ws.map((w) => (w === entry ? { ...w, options: picks } : w)));
        },
        () => {}
      );
    }
  }, [setWords]);

  const fs = recognizer({ model, onWord });
  const { onFrame: recognize } = fs;
  const onFrame = useCallback(
    (frame, meta) => {
      const rec = recorderRef.current;
      if (rec) {
        rec.addFrame(frame, meta);
        if (rec.frameCount % 30 === 1) setRecordedSeconds(rec.seconds);
      }
      recognize(frame, meta);
    },
    [recognize]
  );
  const lm = useLandmarker({ onFrame });
  const { stop: stopCamera } = lm;
  const { reset } = fs;
  useEffect(
    () => () => {
      stopCamera();
      reset();
    },
    [stopCamera, reset]
  );

  const choose = (index, option) =>
    setWords((ws) => ws.map((w, i) => (i === index ? { ...w, text: option, options: [] } : w)));

  const done = async () => {
    await fs.finish();
    const ws = wordsRef.current;
    if (!ws.length) return;
    const scored = ws.filter((w) => typeof w.confidence === "number");
    const mins = ws.map((w) => w.minConfidence);
    onDraft(ws.map((w) => w.text).join(" "), {
      spelled: ws.map((w) => w.spelled).join(" "),
      modelVersion: ws[ws.length - 1].modelVersion,
      confidence: scored.length ? scored.reduce((a, w) => a + w.confidence, 0) / scored.length : null,
      // Hands-free speech uses the least clear letter of all; a word without a score makes it unclear.
      minConfidence: mins.every((c) => typeof c === "number") ? Math.min(...mins) : 0,
      recognizeMs: ws[ws.length - 1].recognizeMs ?? null,
    });
    setWords([]);
  };

  const saveRecording = () => {
    const rec = recorderRef.current;
    if (!rec?.frameCount) return;
    downloadJson(`fingerspell-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, rec.toJSON({
      model: { id: model?.id, version: model?.version, sha256: model?.sha256, beam: model?.output?.beam ? { ...model.output.beam, lm: undefined } : null },
      camera: { fps: lm.fps, delegate: lm.delegate ?? null },
      userAgent: globalThis.navigator?.userAgent,
    }));
  };

  const cameraOn = lm.isActive;
  const ready = fs.status === "ready";

  return (
    <>
      <div className="tm-si-row">
        {cameraOn ? (
          <Button
            onClick={() => {
              lm.stop();
              fs.reset();
            }}
            icon={<MdVideocamOff aria-hidden />}
          >
            {t("signInput.stopCamera", "Stop camera")}
          </Button>
        ) : (
          <Button type="primary" onClick={() => lm.start()} disabled={!ready} icon={<MdVideocam aria-hidden />}>
            {t("signInput.startCamera", "Start camera")}
          </Button>
        )}
        {fs.status === "loading" && (
          <Typography.Text type="secondary">{t("signInput.spellLoading", "Getting the spelling model ready…")}</Typography.Text>
        )}
      </div>

      <LandmarkerView
        lm={lm}
        className="tm-si-camera"
        showStartButton={false}
        showDevicePicker={false}
        idleTitle={t("signInput.cameraOff", "Camera is off")}
        idleHint={t("signInput.spellHint", "Start the camera and fingerspell. Lower your hand after each word.")}
        overlay={
          fs.signing ? (
            <span className="tm-tr-live-badge" role="status">
              {t("signInput.spelling", "Spelling…")}
            </span>
          ) : null
        }
      />

      <div className="tm-si-spelled" aria-live="polite" aria-label={t("signInput.spelledWords", "Spelled words")}>
        {words.map((w, i) => (
          <span key={`${i}-${w.spelled}`} className="tm-si-word">
            <Tag className="tm-si-word-tag">{w.text}</Tag>
            {w.options.map((o) => (
              <Button key={o} size="small" type="dashed" onClick={() => choose(i, o)}>
                {o}
              </Button>
            ))}
          </span>
        ))}
        {fs.live && <span className="tm-si-live-letters">{fs.live}</span>}
        {!words.length && !fs.live && (
          <Typography.Text type="secondary">
            {cameraOn ? t("signInput.spellEmpty", "Letters appear here as you spell.") : t("signInput.sentenceOff", "Start the camera to sign.")}
          </Typography.Text>
        )}
      </div>

      <div className="tm-si-row">
        <Button onClick={done} disabled={!words.length && !fs.signing} icon={<MdSend aria-hidden />}>
          {t("signInput.doneSpelling", "Done spelling")}
        </Button>
        <Button onClick={() => setWords((ws) => ws.slice(0, -1))} disabled={!words.length} icon={<UndoOutlined aria-hidden />}>
          {t("translator.undo", "Undo")}
        </Button>
        <Button
          onClick={() => {
            setWords([]);
            fs.reset();
            recorderRef.current?.clear();
            setRecordedSeconds(0);
          }}
          disabled={!words.length && !fs.live}
        >
          {t("translator.clear", "Clear")}
        </Button>
        {recording && (
          <Button onClick={saveRecording} disabled={!recordedSeconds} icon={<DownloadOutlined aria-hidden />}>
            {t("signInput.saveRecording", "Save recording")} ({recordedSeconds} s)
          </Button>
        )}
      </div>

      {fs.error && <Alert type="warning" showIcon closable onClose={fs.dismissError} message={fs.error} />}
      {model?.attribution && (
        <Typography.Text type="secondary" className="tm-si-attribution">
          {model.attribution}
        </Typography.Text>
      )}
    </>
  );
}

FingerspellPanel.propTypes = {
  model: PropTypes.object.isRequired,
  onDraft: PropTypes.func.isRequired,
  completeWord: PropTypes.func,
  recognizer: PropTypes.func,
  canRecord: PropTypes.bool, // default: platform admins
};
