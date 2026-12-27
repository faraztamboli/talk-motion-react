import React, { useCallback, useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button } from "antd";
import { UndoOutlined } from "@ant-design/icons";
import { MdSend, MdVideocam, MdVideocamOff } from "react-icons/md";
import { useTranslation } from "react-i18next";
import LandmarkerView from "../landmarks/LandmarkerView";
import useLandmarker from "../landmarks/useLandmarker";
import ModelPicker from "../models/ModelPicker";
import SentenceChips from "./SentenceChips";
import useSignRecognizer from "./useSignRecognizer";
import useSharedSignModel, { everydayFirst } from "./isolated/useSharedSignModel";
import useFlag from "../../hooks/useFlag";
import KnownSigns, { SignLimits } from "./KnownSigns";
import UnknownSign from "./UnknownSign";

const MODEL_KEY = "tm_conv_sign_model";

function readModel() {
  try {
    return globalThis.localStorage?.getItem(MODEL_KEY) || null;
  } catch {
    return null;
  }
}

function writeModel(id) {
  try {
    if (id) globalThis.localStorage?.setItem(MODEL_KEY, String(id));
  } catch {
    // remembered for this visit only
  }
}

/**
 * Whole signs, with the shared sign model when one is published for this person (sharedEntry, kind
 * "signs"), otherwise with the signer's own trained model. When they finish,
 * onSentence(text, gloss, meta) gets the English draft (from toEnglish) and the recognized signs;
 * see useSignRecognizer.
 *
 * With the flag sign_screen (WP16) a sign that was not recognised keeps its place and the person
 * decides about it (UnknownSign), the choice of a model is folded away, the points the camera
 * follows are not drawn, and the panel says what it can and cannot do.
 */
export default function SignWordsPanel({ toEnglish, onSentence, sharedEntry = null }) {
  const { t } = useTranslation();
  const clear = useFlag("sign_screen");
  const [modelId, setModelIdState] = useState(readModel);
  const [modelInfo, setModelInfo] = useState(null);

  const setModelId = useCallback((id) => {
    setModelIdState(id);
    writeModel(id);
  }, []);

  const shared = useSharedSignModel(sharedEntry);
  const rec = useSignRecognizer({ modelId, sharedModel: sharedEntry ? shared : null, autoSend: true, onSentence, toEnglish, keepUnknown: clear });
  const lm = useLandmarker({ onFrame: rec.onFrame, fullFace: rec.fullFace, points: !clear });
  const { stop: stopCamera } = lm;
  const { reset: resetSentence } = rec;

  // Leaving the panel turns the camera off.
  useEffect(
    () => () => {
      stopCamera();
      resetSentence();
    },
    [stopCamera, resetSentence]
  );

  const untrained = !sharedEntry && modelInfo?.trained === false;
  const canStart = sharedEntry ? shared.status !== "failed" : Boolean(modelId) && !untrained;
  const cameraOn = lm.isActive;
  const missing = rec.words.filter((w) => w.status === "unknown").length;
  const canSend = rec.words.length > missing || rec.pendingCount > 0 || rec.signing;
  const picker = <ModelPicker scope="usable" value={modelId} onChange={setModelId} onResolve={setModelInfo} size="middle" />;

  return (
    <>
      <div className="tm-si-row">
        {sharedEntry ? (
          <span className="tm-si-shared">
            {t("signInput.sharedSigns", "Knows {{count}} signs", { count: shared.labels.length })}
          </span>
        ) : (
          !clear && picker
        )}
        {cameraOn ? (
          <Button
            onClick={() => {
              lm.stop();
              rec.reset();
            }}
            icon={<MdVideocamOff aria-hidden />}
          >
            {t("signInput.stopCamera", "Stop camera")}
          </Button>
        ) : (
          <Button type="primary" onClick={() => lm.start()} disabled={!canStart} icon={<MdVideocam aria-hidden />}>
            {t("signInput.startCamera", "Start camera")}
          </Button>
        )}
      </div>

      {clear && !sharedEntry && (
        <details className="tm-si-more" open={!modelId}>
          <summary>{t("signInput.advanced", "Advanced")}</summary>
          {picker}
        </details>
      )}
      {clear && <SignLimits />}

      <LandmarkerView
        lm={lm}
        className="tm-si-camera"
        showStartButton={false}
        showDevicePicker={false}
        idleTitle={t("signInput.cameraOff", "Camera is off")}
        idleHint={
          untrained
            ? t("signInput.untrained", "This model isn't trained yet. Choose a trained model.")
            : t("signInput.cameraOffHint", "Start the camera and sign. Lower your hands when you finish.")
        }
        overlay={
          rec.signing ? (
            <span className="tm-tr-live-badge" role="status">
              {t("translator.signing", "Signing…")}
            </span>
          ) : rec.holdStill ? (
            <span className="tm-tr-live-badge" role="status">
              {t("signInput.holdStill", "Hold your hands still for a moment")}
            </span>
          ) : null
        }
      />

      <SentenceChips
        words={rec.words}
        pendingCount={rec.pendingCount}
        onChoose={rec.choose}
        onRemove={rec.remove}
        onConfirm={rec.confirm}
        plain={clear}
        placeholder={
          cameraOn ? t("signInput.sentenceEmpty", "Your signs appear here.") : t("signInput.sentenceOff", "Start the camera to sign.")
        }
      />

      {clear && (
        <UnknownSign words={rec.words} againId={rec.againId} waiting={rec.waiting} cameIn={rec.cameIn} cameInSaid={rec.cameInSaid} cameraOn={cameraOn} onChoose={rec.choose} onAgain={rec.signAgain} onRemove={rec.remove} />
      )}
      {clear && cameraOn && shared.labels.length > 0 && <KnownSigns signs={everydayFirst(shared.labels)} />}

      <div className="tm-si-row">
        <Button onClick={rec.send} disabled={!canSend || rec.sending} loading={rec.sending} icon={<MdSend aria-hidden />}>
          {missing > 0 ? t("signInput.doneWithout", "Done, without what is missing") : t("signInput.done", "Done signing")}
        </Button>
        <Button onClick={rec.undo} disabled={!rec.words.length} icon={<UndoOutlined aria-hidden />}>
          {t("translator.undo", "Undo")}
        </Button>
        <Button onClick={rec.clear} disabled={!rec.words.length && !rec.pendingCount}>
          {t("translator.clear", "Clear")}
        </Button>
      </div>

      {rec.error && <Alert type="warning" showIcon closable onClose={rec.dismissError} message={rec.error} />}
      {sharedEntry && shared.status === "failed" && (
        <Alert type="warning" showIcon message={t("signInput.sharedFailed", "Sign recognition couldn't load. Reload the page to try again.")} />
      )}
      {sharedEntry?.attribution && <p className="tm-si-attribution">{sharedEntry.attribution}</p>}
    </>
  );
}

SignWordsPanel.propTypes = {
  toEnglish: PropTypes.func,
  onSentence: PropTypes.func.isRequired,
  sharedEntry: PropTypes.object,
};
