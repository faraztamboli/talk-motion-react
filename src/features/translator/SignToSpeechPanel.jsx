import React, { useCallback, useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Popover, Slider, Space, Switch, Tag, Tooltip } from "antd";
import { SettingOutlined, UndoOutlined } from "@ant-design/icons";
import { MdSend, MdVideocam, MdVideocamOff } from "react-icons/md";
import { useTranslation } from "react-i18next";
import LandmarkerView from "../landmarks/LandmarkerView";
import useLandmarker from "../landmarks/useLandmarker";
import useSignRecognizer from "../signInput/useSignRecognizer";
import SentenceChips from "../signInput/SentenceChips";
import KnownSigns, { SignLimits } from "../signInput/KnownSigns";
import UnknownSign from "../signInput/UnknownSign";
import { useFlag } from "../../hooks/useFlag";
import VoiceControls from "./VoiceControls";
import SpeakDraft from "../../components/ui/SpeakDraft";
import { PlainLanguage } from "../../components/ui/PlainLanguage";
import { readPref, writePref } from "./prefs";
import useSharedSignModel from "../signInput/isolated/useSharedSignModel";

const MISS_VISIBLE_MS = 3000;

function RecognitionTag({ mode }) {
  const { t } = useTranslation();
  if (mode === "ready") return <Tag color="green">{t("translator.onDevice", "Recognizing on this device")}</Tag>;
  if (mode === "loading" || mode === "checking")
    return <Tag>{t("translator.loadingModel", "Preparing recognition…")}</Tag>;
  if (mode === "server") return <Tag color="blue">{t("translator.onServer", "Recognizing on the server")}</Tag>;
  return null;
}

RecognitionTag.propTypes = { mode: PropTypes.string };

/** '"hello", "how are you" or "play"'; a long list is cut short ("… and 12 more"). */
export function signList(signs, t, max = 8) {
  const shown = signs.slice(0, max).map((s) => `"${s}"`);
  if (signs.length > max) {
    return t("translator.signListMore", "{{list}} and {{count}} more", { list: shown.join(", "), count: signs.length - max });
  }
  if (shown.length < 2) return shown.join("");
  return t("translator.signListOr", "{{list}} or {{last}}", { list: shown.slice(0, -1).join(", "), last: shown[shown.length - 1] });
}

/**
 * Sign -> speech. `simple` is the page without the model catalogue: the model is chosen out of
 * sight, `preparing` while that happens, and `knownSigns` are the signs it recognizes, so people know
 * what to try. When no model is available the panel says so plainly instead of showing dead controls.
 */
export default function SignToSpeechPanel(props) {
  const { t } = useTranslation();
  const { modelId, simple = false, preparing = false, sharedEntry = null } = props;
  if (simple && !modelId && !preparing && !sharedEntry) {
    return (
      <section className="tm-tr-panel" aria-labelledby="tm-tr-sign-title">
        <header className="tm-tr-panel-head">
          <div>
            <h2 id="tm-tr-sign-title">{t("translator.signTitle", "Sign to speech")}</h2>
            <p className="tm-tr-muted">{t("translator.signSubtitle", "Sign to the camera; your sentence is spoken aloud.")}</p>
          </div>
        </header>
        <div className="tm-tr-notready" role="status">
          <strong>{t("translator.signNotReadyTitle", "Signing to the camera isn't ready for your account yet.")}</strong>
          <span>{t("translator.signNotReadyText", "You can still talk: press Speak, and your words are signed.")}</span>
        </div>
      </section>
    );
  }
  return <SignToSpeechWorking {...props} />;
}

/**
 * Sign -> speech: camera, live sentence with Send / Undo / Clear, and the spoken result.
 * `speech` is the page's useSpeechOutput, `speakDraft` its useConfirmToSpeak (nothing is spoken
 * for the signer until they tap Speak, unless they turned on "Speak automatically").
 */
function SignToSpeechWorking({
  modelId,
  sharedEntry = null,
  untrained: modelUntrained = false,
  preparing = false,
  knownSigns = [],
  speech,
  speakDraft,
  onSentence,
}) {
  const { t } = useTranslation();
  // Deaf-first WP16: a sign that was not recognised keeps its place and waits for the person.
  const clear = useFlag("sign_screen");
  const [points, setPointsState] = useState(() => readPref("points", false));
  // A shared sign model, when published for this person, recognizes the signs instead of the account's model.
  const shared = useSharedSignModel(sharedEntry);
  const untrained = !sharedEntry && modelUntrained;
  const canSign = sharedEntry ? shared.status !== "failed" : Boolean(modelId) && !untrained;
  const [autoSend, setAutoSendState] = useState(() => readPref("autoSend", true));
  const [idleMs, setIdleMsState] = useState(() => readPref("idleMs", 1500));
  const [lastSentence, setLastSentence] = useState(null);
  const [now, setNow] = useState(Date.now());

  const handleSentence = useCallback(
    (text, gloss, meta) => {
      setLastSentence({ text, gloss, at: Date.now(), leftOut: meta?.leftOut || 0 });
      onSentence?.(text, gloss, meta);
    },
    [onSentence]
  );

  const rec = useSignRecognizer({ modelId, sharedModel: sharedEntry ? shared : null, autoSend, idleMs, onSentence: handleSentence, keepUnknown: clear });
  const lm = useLandmarker({ onFrame: rec.onFrame, fullFace: rec.fullFace, points: !clear || points });

  // Show "didn't catch that" for a few seconds after a miss.
  useEffect(() => {
    if (!rec.lastMiss) return undefined;
    setNow(Date.now());
    const id = setTimeout(() => setNow(Date.now()), MISS_VISIBLE_MS + 50);
    return () => clearTimeout(id);
  }, [rec.lastMiss]);
  const showMiss = !clear && rec.lastMiss && now - rec.lastMiss.at < MISS_VISIBLE_MS;

  // Stopping the camera also drops the half-made sentence.
  const stopCamera = () => {
    lm.stop();
    rec.reset();
  };

  const setAutoSend = (on) => {
    setAutoSendState(on);
    writePref("autoSend", on);
  };
  const setIdleMs = (ms) => {
    setIdleMsState(ms);
    writePref("idleMs", ms);
  };

  const seconds = (idleMs / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 });
  const settings = (
    <div className="tm-tr-settings">
      <label className="tm-tr-setting-row">
        <Switch checked={autoSend} onChange={setAutoSend} size="small" aria-label={t("translator.autoSend", "Send when I lower my hands")} />
        <span>{t("translator.autoSend", "Send when I lower my hands")}</span>
      </label>
      <label className="tm-tr-setting-col">
        <span>
          {t("translator.idleLabel", "Hands down for {{seconds}} s", { seconds })}
        </span>
        <Slider
          min={800}
          max={4000}
          step={100}
          value={idleMs}
          onChange={setIdleMs}
          disabled={!autoSend}
          tooltip={{ formatter: (v) => `${(v / 1000).toFixed(1)} s` }}
          ariaLabelForHandle={t("translator.idleAria", "How long hands must be down before sending")}
          ariaValueTextFormatterForHandle={(v) => `${(v / 1000).toFixed(1)} s`}
        />
      </label>
      {clear && (
        <label className="tm-tr-setting-row">
          <Switch
            checked={points}
            onChange={(on) => {
              setPointsState(on);
              writePref("points", on);
            }}
            size="small"
            aria-label={t("translator.showPoints", "Show the points it follows on my hands")}
          />
          <span>{t("translator.showPoints", "Show the points it follows on my hands")}</span>
        </label>
      )}
    </div>
  );

  const cameraOn = lm.isActive;
  const missing = rec.words.filter((w) => w.status === "unknown").length;
  const canSend = rec.words.length > missing || rec.pendingCount > 0 || rec.signing;

  return (
    <section className="tm-tr-panel" aria-labelledby="tm-tr-sign-title">
      <header className="tm-tr-panel-head">
        <div>
          <h2 id="tm-tr-sign-title">{t("translator.signTitle", "Sign to speech")}</h2>
          <p className="tm-tr-muted">{t("translator.signSubtitle", "Sign to the camera; your sentence is spoken aloud.")}</p>
        </div>
        <RecognitionTag mode={rec.recognitionMode} />
      </header>

      {clear && <SignLimits />}
      <LandmarkerView
        lm={lm}
        idleTitle={t("translator.cameraOffTitle", "Camera is off")}
        idleHint={
          untrained
            ? t("translator.untrainedHint", "This model hasn't been trained yet, so it can't recognize signs. Speech to sign still works, or choose a trained model.")
            : (modelId || sharedEntry) && knownSigns.length
            ? t("translator.cameraOffKnown", "Turn the camera on, then sign {{signs}}.", { signs: signList(knownSigns, t) })
            : modelId
            ? t("translator.cameraOffHint", "Turn the camera on and start signing.")
            : preparing
            ? t("translator.preparing", "Getting your signs ready…")
            : t("translator.chooseModelFirst", "Choose a model above first.")
        }
        showStartButton={canSign}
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

      <div className="tm-tr-row">
        {cameraOn ? (
          <Button onClick={stopCamera} icon={<MdVideocamOff aria-hidden />}>
            {t("translator.stopCamera", "Stop camera")}
          </Button>
        ) : (
          <Button type="primary" onClick={() => lm.start()} disabled={!canSign} icon={<MdVideocam aria-hidden />}>
            {t("translator.startCamera", "Start camera")}
          </Button>
        )}
        <Popover content={settings} trigger="click" title={t("translator.sentenceSettings", "Sentence settings")}>
          <Button icon={<SettingOutlined aria-hidden />} aria-label={t("translator.sentenceSettings", "Sentence settings")}>
            {t("translator.settings", "Settings")}
          </Button>
        </Popover>
      </div>

      <SentenceChips
        words={rec.words}
        pendingCount={rec.pendingCount}
        onChoose={rec.choose}
        onRemove={rec.remove}
        onConfirm={rec.confirm}
        plain={clear}
        placeholder={
          cameraOn ? t("translator.sentenceEmpty", "Recognized signs appear here.") : t("translator.sentenceOff", "Start the camera to sign.")
        }
      />
      {clear && (
        <UnknownSign words={rec.words} againId={rec.againId} waiting={rec.waiting} cameIn={rec.cameIn} cameInSaid={rec.cameInSaid} cameraOn={cameraOn} onChoose={rec.choose} onAgain={rec.signAgain} onRemove={rec.remove} />
      )}
      {cameraOn && knownSigns.length > 0 && <KnownSigns signs={knownSigns} />}
      {sharedEntry && shared.status === "failed" && (
        <Alert type="warning" showIcon className="tm-tr-alert" message={t("translator.sharedFailed", "Sign recognition couldn't load. Reload the page to try again.")} />
      )}
      {showMiss && (
        <p className="tm-tr-muted" role="status">
          {t("translator.miss", "That sign wasn't clear. Try it again.")}
        </p>
      )}

      <div className="tm-tr-row">
        <Button type="primary" onClick={rec.send} disabled={!canSend || rec.sending} loading={rec.sending} icon={<MdSend aria-hidden />}>
          {missing > 0 ? t("translator.sendWithout", "Send without what is missing") : t("translator.send", "Send")}
        </Button>
        <Tooltip title={t("translator.undoTip", "Remove the last word")}>
          <Button onClick={rec.undo} disabled={!rec.words.length} icon={<UndoOutlined aria-hidden />}>
            {t("translator.undo", "Undo")}
          </Button>
        </Tooltip>
        <Button onClick={rec.clear} disabled={!rec.words.length && !rec.pendingCount}>
          {t("translator.clear", "Clear")}
        </Button>
      </div>
      <p className="tm-tr-hint">
        {autoSend && !missing
          ? t("translator.autoHint", "Lower your hands for {{seconds}} s to send, or tap Send.", { seconds })
          : t("translator.manualHint", "Tap Send when your sentence is complete.")}
      </p>
      {sharedEntry?.attribution && <p className="tm-tr-attribution">{sharedEntry.attribution}</p>}

      {rec.error && (
        <Alert
          type="warning"
          showIcon
          closable
          onClose={rec.dismissError}
          message={rec.error}
          className="tm-tr-alert"
        />
      )}

      <div className="tm-tr-output" aria-live="polite">
        {lastSentence ? (
          <>
            <p className="tm-tr-output-label">{t("translator.youSigned", "You signed")}</p>
            <p className="tm-tr-output-text">{lastSentence.text}</p>
            {lastSentence.leftOut > 0 && <p className="tm-si-limits">{t("signInput.leftOut", "A sign that was not recognised is left out here")}</p>}
            {lastSentence.gloss.join(" ").toLowerCase() !== lastSentence.text.toLowerCase() && (
              <p className="tm-tr-muted">
                {t("translator.signs", "Signs")}: {lastSentence.gloss.join(" ")}
              </p>
            )}
            <PlainLanguage text={lastSentence.text} />
          </>
        ) : (
          <p className="tm-tr-muted">{t("translator.outputEmpty", "Your signed sentences appear here and are spoken aloud.")}</p>
        )}
        <SpeakDraft {...speakDraft} volume={speech.volume} />
      </div>

      <Space direction="vertical" className="tm-tr-voice-wrap">
        <VoiceControls speech={speech} />
      </Space>
    </section>
  );
}

SignToSpeechPanel.propTypes = {
  modelId: PropTypes.string,
  sharedEntry: PropTypes.object,
  simple: PropTypes.bool,
  preparing: PropTypes.bool,
};

SignToSpeechWorking.propTypes = {
  modelId: PropTypes.string,
  sharedEntry: PropTypes.object,
  untrained: PropTypes.bool,
  preparing: PropTypes.bool,
  knownSigns: PropTypes.arrayOf(PropTypes.string),
  speech: PropTypes.object.isRequired,
  speakDraft: PropTypes.object.isRequired,
  onSentence: PropTypes.func,
};
