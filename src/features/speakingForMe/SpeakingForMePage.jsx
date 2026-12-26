import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Input,
  List,
  Skeleton,
  Space,
  Switch,
  Tag,
  Typography,
  Upload,
} from "antd";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { notices } from "../../components/accessibility/notices";
import {
  DeleteOutlined,
  EditOutlined,
  EyeInvisibleOutlined,
  PlusOutlined,
  SoundOutlined,
  UploadOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  addPhrase,
  createPersonalVoice,
  deletePersonalVoice,
  editPhrase,
  getAbout,
  listVoices,
  removePhrase,
  restorePhrases,
  saveAbout,
} from "./api";
import useQuickPhrases, { groupPhrases } from "./useQuickPhrases";
import VoiceRecorder, { recorderSupported } from "./VoiceRecorder";
import PhraseManager from "./PhraseManager";
import FactsCard from "./FactsCard";
import { useFlag } from "../../hooks/useFlag";
import "./speakingForMe.css";

const ABOUT_PLACEHOLDER =
  "For example: My name is Sam Lee. I am Deaf and I read lips a little. I am allergic to penicillin. My doctor is Dr. Patel.";

// With "Facts about me" (AI-15) the note is only background: names and allergies belong in the facts.
const BACKGROUND_PLACEHOLDER = "For example: I read lips a little. I work in a bakery. Short, simple sentences are best for me.";

// Something to read for a voice recording: varied sounds, about a minute at a calm pace.
export const READ_ALOUD =
  "Hello, thank you for waiting. I would like to ask a few questions before we start. " +
  "Could you please tell me how long this usually takes, and whether I need to bring anything with me? " +
  "On Tuesday I can come in the morning, but on Friday I am busy until four o'clock. " +
  "The quick brown fox jumps over the lazy dog, and the yellow bus stops beside the old church. " +
  "If anything changes, please send me a message. I really appreciate your help today.";

/**
 * About me: a note reply suggestions may use, only if the person turns that on. With confirmed
 * facts (AI-15) the service still reads it, but no line of it is offered as a reply.
 */
function AboutCard({ facts = false }) {
  const { t } = useTranslation();
  const [state, setState] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    getAbout()
      .then((res) => setState({ aboutMe: res.about_me || "", useInSuggestions: Boolean(res.use_in_suggestions), max: res.max_chars || 1000 }))
      .catch((err) => setError(err.message));
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const res = await saveAbout(state);
      setState((s) => ({ ...s, aboutMe: res.about_me, useInSuggestions: res.use_in_suggestions }));
      notices.success(t("speaking.saved", "Saved"));
    } catch (err) {
      notices.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title={<><UserOutlined /> {t("speaking.aboutTitle", "About me")}</>}>
      {error && <Alert type="warning" showIcon message={error} />}
      {!state && !error && <Skeleton active />}
      {state && (
        <Space direction="vertical" style={{ width: "100%" }}>
          <Typography.Paragraph type="secondary">
            {facts
              ? t(
                  "speaking.aboutHelpFacts",
                  "Background in your own words, to help with the wording of reply suggestions. Lines of this note are not offered as replies. Put what you want to be able to say, like your name or an allergy, in Facts about me."
                )
              : t(
                  "speaking.aboutHelp",
                  "Facts you often need to say, like your name or an allergy. Reply suggestions can use them, so when someone asks your name, a suggestion can answer it."
                )}
          </Typography.Paragraph>
          <Input.TextArea
            value={state.aboutMe}
            onChange={(e) => setState((s) => ({ ...s, aboutMe: e.target.value }))}
            maxLength={state.max}
            showCount
            className="sfm-about-input"
            autoSize={{ minRows: 3, maxRows: 8 }}
            placeholder={facts ? t("speaking.aboutPlaceholderFacts", BACKGROUND_PLACEHOLDER) : t("speaking.aboutPlaceholder", ABOUT_PLACEHOLDER)}
            aria-label={t("speaking.aboutTitle", "About me")}
          />
          <label className="sfm-row">
            <Switch
              checked={state.useInSuggestions}
              onChange={(v) => setState((s) => ({ ...s, useInSuggestions: v }))}
              aria-label={t("speaking.aboutUse", "Let reply suggestions use this")}
            />
            <span>
              {t("speaking.aboutUse", "Let reply suggestions use this")}
              <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                {t(
                  "speaking.aboutPrivacy",
                  "When this is on, this note is sent with each suggestion request to the outside language service that writes suggestions (OpenAI). It is never sent in private mode. Leave out anything you would not want shared."
                )}
              </Typography.Paragraph>
            </span>
          </label>
          <Button type="primary" onClick={save} loading={saving}>
            {t("speaking.save", "Save")}
          </Button>
        </Space>
      )}
    </Card>
  );
}

function PhraseRow({ phrase, onChanged }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(phrase.text);

  const save = async () => {
    try {
      await editPhrase(phrase.id, text);
      setEditing(false);
      onChanged();
    } catch (err) {
      notices.error(err.message);
    }
  };

  const remove = async () => {
    try {
      await removePhrase(phrase.id);
      onChanged();
    } catch (err) {
      notices.error(err.message);
    }
  };

  if (editing) {
    return (
      <List.Item>
        <div className="sfm-row" style={{ width: "100%" }}>
          <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} onPressEnter={save} autoFocus />
          <Button type="primary" onClick={save}>{t("speaking.save", "Save")}</Button>
          <Button onClick={() => setEditing(false)}>{t("speaking.cancel", "Cancel")}</Button>
        </div>
      </List.Item>
    );
  }
  return (
    <List.Item
      actions={
        phrase.own
          ? [
              <Button key="edit" type="text" icon={<EditOutlined />} onClick={() => setEditing(true)} aria-label={t("speaking.edit", "Edit")} />,
              <AccessibleConfirm key="del" title={t("speaking.deletePhrase", "Delete this phrase?")} onConfirm={remove}>
                <Button type="text" danger icon={<DeleteOutlined />} aria-label={t("speaking.delete", "Delete")} />
              </AccessibleConfirm>,
            ]
          : [
              <Button key="hide" type="text" icon={<EyeInvisibleOutlined />} onClick={remove}>
                {t("speaking.hide", "Hide")}
              </Button>,
            ]
      }
    >
      {phrase.text}
    </List.Item>
  );
}

/** My phrases: add your own, edit them, hide built-in ones you never use. */
function PhrasesCard() {
  const { t } = useTranslation();
  const { items, loading, error, reload } = useQuickPhrases({ signedIn: true });
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const groups = useMemo(() => groupPhrases(items), [items]);

  const add = async () => {
    if (!text.trim()) return;
    setAdding(true);
    try {
      await addPhrase(text.trim());
      setText("");
      await reload();
    } catch (err) {
      notices.error(err.message);
    } finally {
      setAdding(false);
    }
  };

  const restore = async () => {
    try {
      await restorePhrases();
      await reload();
    } catch (err) {
      notices.error(err.message);
    }
  };

  return (
    <Card
      title={<><SoundOutlined /> {t("speaking.phrasesTitle", "My phrases")}</>}
      extra={<Button type="link" onClick={restore}>{t("speaking.restore", "Show hidden phrases")}</Button>}
    >
      <Typography.Paragraph type="secondary">
        {t(
          "speaking.phrasesHelp",
          "Things you say often. In a conversation, open Phrases and tap one to say it. Phrases work even without suggestions or an internet language service."
        )}
      </Typography.Paragraph>
      <div className="sfm-row" style={{ marginBottom: 16 }}>
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={200}
          onPressEnter={add}
          placeholder={t("speaking.newPhrase", "Type a phrase, for example: I need a few minutes to read this.")}
          aria-label={t("speaking.newPhraseLabel", "New phrase")}
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={add} loading={adding} disabled={!text.trim()}>
          {t("speaking.add", "Add")}
        </Button>
      </div>
      {error && <Alert type="warning" showIcon message={error} />}
      {loading ? (
        <Skeleton active />
      ) : (
        groups.map((g) => (
          <div key={g.key}>
            <Typography.Title level={2} className="tm-page-subtitle">{t(`speaking.set.${g.key}`, g.label)}</Typography.Title>
            <List size="small" dataSource={g.items} renderItem={(p) => <PhraseRow phrase={p} onChanged={reload} />} />
          </div>
        ))
      )}
    </Card>
  );
}

/** My voice: a personal voice made from the person's own recordings (voice_clone flag). */
function VoiceCard() {
  const { t } = useTranslation();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState("");
  const [files, setFiles] = useState([]);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    listVoices()
      .then(setInfo)
      .catch((err) => setError(err.message));
  }, []);
  useEffect(load, [load]);

  const personal = (info?.voices || []).filter((v) => v.personal);

  const create = async () => {
    setBusy(true);
    try {
      await createPersonalVoice({ name: name.trim(), consentText: info.consent_text, files, provider: info.provider });
      notices.success(t("speaking.voiceMade", "Your voice is ready. Pick it under Voice in a conversation."));
      setName("");
      setFiles([]);
      setAgreed(false);
      load();
    } catch (err) {
      notices.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (voice) => {
    try {
      await deletePersonalVoice(voice.profile_id);
      load();
    } catch (err) {
      notices.error(err.message);
    }
  };

  if (error) return <Card title={t("speaking.voiceTitle", "My voice")}><Alert type="warning" showIcon message={error} /></Card>;
  if (!info) return <Card title={t("speaking.voiceTitle", "My voice")}><Skeleton active /></Card>;
  if (!info.can_clone && personal.length === 0) {
    return (
      <Card title={t("speaking.voiceTitle", "My voice")}>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
          {t(
            "speaking.voiceSoon",
            "In a conversation you can choose one of the built-in voices under Voice. Personal voices, made from recordings of your own voice, are not available for your account yet."
          )}
        </Typography.Paragraph>
      </Card>
    );
  }

  const tooMany = personal.length >= (info.max_personal || 3);
  return (
    <Card title={<><SoundOutlined /> {t("speaking.voiceTitle", "My voice")}</>}>
      {personal.length > 0 && (
        <List
          size="small"
          dataSource={personal}
          renderItem={(v) => (
            <List.Item
              actions={[
                <AccessibleConfirm
                  key="del"
                  title={t("speaking.deleteVoice", "Delete this voice? It is deleted everywhere and can't be used again.")}
                  onConfirm={() => remove(v)}
                >
                  <Button type="text" danger icon={<DeleteOutlined />}>{t("speaking.delete", "Delete")}</Button>
                </AccessibleConfirm>,
              ]}
            >
              {v.name} <Tag>{t("speaking.yours", "only you can use it")}</Tag>
            </List.Item>
          )}
        />
      )}
      {info.can_clone && !tooMany && (
        <Space direction="vertical" style={{ width: "100%" }}>
          <Typography.Paragraph type="secondary">
            {t(
              "speaking.voiceHelp",
              "Make a voice that sounds like you from 1 to 3 minutes of clear speech: record yourself reading the text below, or upload old recordings or videos of you speaking (for example, if you are losing or have lost your voice). Quiet rooms work best."
            )}
          </Typography.Paragraph>
          <div className="sfm-read-aloud">{t("speaking.readAloud", READ_ALOUD)}</div>
          <Space wrap>
            {recorderSupported() && <VoiceRecorder onRecorded={(f) => setFiles((list) => [...list, f].slice(-3))} disabled={busy} />}
            <Upload
              accept="audio/*,video/mp4,video/webm"
              multiple
              showUploadList={false}
              beforeUpload={(f) => {
                setFiles((list) => [...list, f].slice(-3));
                return false;
              }}
            >
              <Button icon={<UploadOutlined />}>{t("speaking.upload", "Upload recordings")}</Button>
            </Upload>
          </Space>
          {files.length > 0 && (
            <List
              size="small"
              dataSource={files}
              renderItem={(f, i) => (
                <List.Item
                  actions={[
                    <Button key="x" type="text" onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}>
                      {t("speaking.remove", "Remove")}
                    </Button>,
                  ]}
                >
                  {f.name} ({Math.max(1, Math.round(f.size / 1024))} KB)
                </List.Item>
              )}
            />
          )}
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            placeholder={t("speaking.voiceName", "Name for this voice, for example: My voice")}
            aria-label={t("speaking.voiceNameLabel", "Voice name")}
          />
          <div className="sfm-consent">
            <Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)}>
              {info.consent_text}
            </Checkbox>
            <Typography.Paragraph type="secondary" style={{ margin: "8px 0 0" }}>
              {t(
                "speaking.voicePrivacy",
                "Your recordings are sent to our voice provider (ElevenLabs) to make the voice, and TalkMotion does not keep them. The voice stays with ElevenLabs until you delete it here."
              )}
            </Typography.Paragraph>
          </div>
          <Button
            type="primary"
            onClick={create}
            loading={busy}
            disabled={!agreed || !name.trim() || files.length === 0}
          >
            {t("speaking.makeVoice", "Make my voice")}
          </Button>
        </Space>
      )}
    </Card>
  );
}

/** /conversation/speaking: how TalkMotion speaks for this person. */
export default function SpeakingForMePage() {
  const { t } = useTranslation();
  // Deaf-first WP9: favourites, categories and one's own order come with the larger board.
  const board = useFlag("phrase_board");
  // Deaf-first AI-15: facts the person confirmed, beside the free note.
  const facts = useFlag("confirmed_facts");
  return (
    <div className="sfm-page">
      <Typography.Title level={1} className="tm-page-title">
        {t("speaking.title", "Speaking for me")}
      </Typography.Title>
      <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
        {t(
          "speaking.intro",
          "Set up how TalkMotion speaks for you in a conversation: phrases you can say with one tap, facts suggestions can use, and your voice."
        )}{" "}
        <Link to="/conversation" className="tm-text-link">{t("conversation.startNew", "Start a conversation")}</Link>
      </Typography.Paragraph>
      {board ? <PhraseManager /> : <PhrasesCard />}
      {facts && <FactsCard />}
      <AboutCard facts={facts} />
      <VoiceCard />
    </div>
  );
}
