import React, { useCallback, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Button, ConfigProvider, Popover, Segmented } from "antd";
import { AudioOutlined, CameraOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import MetaDecorator from "../../components/MetaDecorator";
import ErrorBoundary from "../../components/ErrorBoundary";
import ModelPicker from "../models/ModelPicker";
import { useListModelsQuery } from "../models/modelsApi";
import { useFlag } from "../../hooks/useFlag";
import { hasRpc, rpc, sessionToken } from "../../api/rpc";
import { addConversationEntry } from "../../app/features/conversationSlice";
import useConfirmToSpeak from "../../hooks/useConfirmToSpeak";
import { clearEnough } from "../signInput/sentence";
import useSpeechOutput from "./useSpeechOutput";
import SignToSpeechPanel from "./SignToSpeechPanel";
import SpeechToSignPanel from "./SpeechToSignPanel";
import { useSelfSpeechGuard } from "../conversation/audioGuard";
import TranscriptPanel from "./TranscriptPanel";
import { readPref, writePref } from "./prefs";
import useSignModels from "../signInput/fingerspell/useSignModels";
import { everydayFirst } from "../signInput/isolated/useSharedSignModel";
import usePhone from "../../hooks/usePhone";
import { useTheme } from "../../theme/ThemeProvider";
import "./translator.css";

// Darker primary and danger colours so white button text meets WCAG AA (4.5:1).
const THEME = { token: { colorPrimary: "#0b57d0", colorLink: "#0b57d0", colorError: "#b42318" } };

/** Languages the server can translate; ["en-US"] when it doesn't say. */
function useServerLanguages() {
  const [languages, setLanguages] = useState(["en-US"]);
  useEffect(() => {
    if (!hasRpc("languagesSupported")) return undefined;
    let cancelled = false;
    rpc("languagesSupported", [], { raw: true })
      .then((res) => {
        const list = res && typeof res === "object" && !Array.isArray(res) ? Object.keys(res) : [];
        if (!cancelled && list.length) setLanguages(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return languages;
}

/**
 * With the model catalogue hidden (legacy_models_visible off) nobody picks a model: the first usable
 * trained one is used, out of sight. Renders nothing; tells the page while it is still looking.
 */
function AutoVocabulary({ value, onChange, onResolve, onLoading }) {
  const { data, isLoading, isError } = useListModelsQuery({ scope: "usable", search: "", offset: 0, limit: 50, sort: "recent" });
  const rows = useMemo(() => data?.rows || [], [data]);
  const selected = rows.find((m) => String(m.id) === String(value));
  useEffect(() => {
    onResolve?.(selected || null);
  }, [onResolve, selected]);
  useEffect(() => {
    if (isLoading || selected) return;
    const first = rows.find((m) => m.trained !== false) || rows[0];
    onChange(first ? first.id : null);
  }, [isLoading, onChange, rows, selected]);
  const looking = isLoading || (!isError && !selected && rows.length > 0);
  useEffect(() => {
    onLoading?.(looking);
  }, [onLoading, looking]);
  return null;
}

AutoVocabulary.propTypes = {
  value: PropTypes.string,
  onChange: PropTypes.func.isRequired,
  onResolve: PropTypes.func,
  onLoading: PropTypes.func,
};

/** The signs a model recognizes ("hello", "how are you"…), so people know what to try; [] when unknown. */
export function knownSignsOf(details) {
  const labels = Array.isArray(details?.labels) ? details.labels : [];
  return labels.filter((l) => typeof l === "string" && l.trim() && !/^<.*>$/.test(l.trim()));
}

function useKnownSigns(modelId, enabled) {
  const [signs, setSigns] = useState([]);
  useEffect(() => {
    setSigns([]);
    if (!enabled || !modelId || !hasRpc("getModelDetails")) return undefined;
    let cancelled = false;
    rpc("getModelDetails", [sessionToken(), modelId], { raw: true })
      .then((res) => {
        if (!cancelled) setSigns(knownSignsOf(res));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [modelId, enabled]);
  return signs;
}

function HowItWorks({ withModels }) {
  const { t } = useTranslation();
  return (
    <ol className="tm-tr-help">
      {withModels && <li>{t("translator.help1", "Choose the model (the vocabulary of signs) to translate with.")}</li>}
      <li>{t("translator.help2", "Sign to speech: start the camera and sign. Each sign appears as a word; tap a word to change or remove it.")}</li>
      <li>{t("translator.help3", "Lower your hands, or tap Send, and the sentence is ready to speak. Tap Speak, or turn on Speak automatically.")}</li>
      <li>{t("translator.help4", "Speech to sign: press Speak and talk. Your words are shown as sign videos or by the avatar.")}</li>
      <li>{t("translator.help5", "While a sentence is spoken aloud the microphone pauses, so the translator doesn't hear itself.")}</li>
      {!withModels && <li>{t("translator.help6", "The avatar fingerspells words it has no sign for yet.")}</li>}
    </ol>
  );
}

HowItWorks.propTypes = { withModels: PropTypes.bool };

/** Its children, behind the word "Advanced" when `on`. */
function Folded({ on, open, children }) {
  const { t } = useTranslation();
  if (!on) return children;
  return (
    <details className="tm-si-more" open={open}>
      <summary>{t("signInput.advanced", "Advanced")}</summary>
      {children}
    </details>
  );
}

Folded.propTypes = { on: PropTypes.bool, open: PropTypes.bool, children: PropTypes.node };

/** The Translator (/converter): sign to speech and speech to sign, side by side. */
export default function TranslatorPage() {
  const { t } = useTranslation();
  // Its own blue is for the light theme; dark and high contrast use the theme's own colours.
  const { theme } = useTheme();
  const dispatch = useDispatch();
  const catalogueVisible = useFlag("legacy_models_visible");
  // Deaf-first WP16: the choice of a model is folded away; it opens by itself while none is chosen.
  const clear = useFlag("sign_screen");
  // A link such as "Try it in the Translator" (/converter?model=7) picks the model; otherwise the
  // last one used on this device.
  const [params] = useSearchParams();
  const [modelId, setModelIdState] = useState(() => {
    const fromLink = params.get("model");
    if (fromLink) writePref("model", fromLink);
    return fromLink || readPref("model", null);
  });
  // The chosen model's row, once the picker has loaded it. An untrained model can still show signs
  // (speech to sign) but cannot recognize them (sign to speech).
  const [modelInfo, setModelInfo] = useState(null);
  const [lookingForModel, setLookingForModel] = useState(!catalogueVisible);
  // A shared sign model (kind "signs", published to testers through the sign_input flag) replaces
  // the per-user model for sign to speech.
  const signModels = useSignModels(useFlag("sign_input"));
  const signsEntry = useMemo(() => signModels.find((m) => m.kind === "signs") || null, [signModels]);
  const modelSigns = useKnownSigns(modelId, !signsEntry && !catalogueVisible && modelInfo?.trained !== false);
  const sharedSigns = useMemo(() => everydayFirst(signsEntry?.labels), [signsEntry]);
  const knownSigns = signsEntry ? sharedSigns : modelSigns;
  const languages = useServerLanguages();
  const speech = useSpeechOutput({ lang: languages[0] || "en-US" });
  const speakDraft = useConfirmToSpeak(speech.speak);
  // AUD-4 (flag audio_intent): the microphone stays paused a moment after the page stops
  // speaking, so the room's echo of its own voice is not heard as new speech.
  const audioIntent = useFlag("audio_intent");
  const speakingWithTail = useSelfSpeechGuard(speech.speaking);

  const setModelId = useCallback((id) => {
    setModelIdState(id ? String(id) : null);
    writePref("model", id ? String(id) : null);
  }, []);

  const onSentence = useCallback(
    (text, gloss, meta) => {
      dispatch(addConversationEntry({ source: "sign", text }));
      // Even with "Speak automatically" on, an unclear sentence waits for a tap (TM-INV-003).
      speakDraft.offer(text, speech.volume, { clear: clearEnough(meta) });
    },
    [dispatch, speakDraft, speech.volume]
  );
  const onTranscript = useCallback((text) => dispatch(addConversationEntry({ source: "voice", text })), [dispatch]);

  // A phone shows one direction at a time (both panels stay mounted, so switching back keeps
  // the camera, the sentence and the settings). Remembered on this device.
  const phone = usePhone();
  const [side, setSide] = useState(() => (readPref("phoneSide", "sign") === "speech" ? "speech" : "sign"));
  const chooseSide = (value) => {
    setSide(value);
    writePref("phoneSide", value);
  };

  return (
    <ConfigProvider theme={theme === "light" ? THEME : undefined}>
      <MetaDecorator title="TalkMotion | Translator" description="Translate between sign language and speech, both ways." />
      <div className="tm-tr-page" role="region" aria-labelledby="tm-tr-title">
        <header className="tm-tr-header">
          <div>
            <h1 id="tm-tr-title">{t("translator.title", "Translator")}</h1>
            <p className="tm-tr-muted">{t("translator.subtitle", "Sign to speech and speech to sign, in real time.")}</p>
          </div>
          <div className="tm-tr-header-tools">
            {catalogueVisible ? (
              <Folded on={clear} open={!modelId}>
                <label className="tm-tr-field" htmlFor="tm-tr-model">
                  <span>{t("translator.model", "Model")}</span>
                  <ModelPicker id="tm-tr-model" scope="usable" allowUntrained value={modelId} onChange={setModelId} onResolve={setModelInfo} />
                </label>
              </Folded>
            ) : (
              <AutoVocabulary value={modelId} onChange={setModelId} onResolve={setModelInfo} onLoading={setLookingForModel} />
            )}
            <Popover content={<HowItWorks withModels={catalogueVisible} />} title={t("translator.howTitle", "How the Translator works")} trigger="click" placement="bottomRight">
              <Button icon={<QuestionCircleOutlined aria-hidden />}>{t("translator.help", "How it works")}</Button>
            </Popover>
          </div>
        </header>

        {phone && (
          <Segmented
            block
            size="large"
            className="tm-tr-switch"
            aria-label={t("translator.direction", "Which way to translate")}
            value={side}
            onChange={chooseSide}
            options={[
              { value: "sign", label: <span className="tm-tr-switch__opt"><CameraOutlined aria-hidden /> {t("translator.signToSpeech", "Sign to speech")}</span> },
              { value: "speech", label: <span className="tm-tr-switch__opt"><AudioOutlined aria-hidden /> {t("translator.speechToSign", "Speech to sign")}</span> },
            ]}
          />
        )}

        <div className={`tm-tr-grid${phone ? ` tm-tr-grid--phone tm-tr-grid--${side}` : ""}`}>
          <ErrorBoundary compact title={t("translator.panelFailed", "This panel stopped working.")}>
            <SignToSpeechPanel
              modelId={modelId}
              untrained={modelInfo?.trained === false}
              sharedEntry={signsEntry}
              simple={!catalogueVisible}
              preparing={!catalogueVisible && lookingForModel}
              knownSigns={knownSigns}
              speech={speech}
              speakDraft={speakDraft}
              onSentence={onSentence}
            />
          </ErrorBoundary>
          <ErrorBoundary compact title={t("translator.panelFailed", "This panel stopped working.")}>
            <SpeechToSignPanel
              modelId={modelId}
              sharedAvatar={!catalogueVisible}
              languages={languages}
              onTranscript={onTranscript}
              suspended={audioIntent ? speakingWithTail : speech.speaking}
            />
          </ErrorBoundary>
        </div>

        <ErrorBoundary compact>
          <TranscriptPanel />
        </ErrorBoundary>
      </div>
    </ConfigProvider>
  );
}
