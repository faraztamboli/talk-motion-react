import React, { useEffect, useRef, useState } from "react";
import { Button, Input, Popover, Select, Switch, Tooltip } from "antd";
import { AppstoreOutlined, BulbOutlined, CloseOutlined, SettingOutlined, SoundOutlined } from "@ant-design/icons";
import { FaSignLanguage } from "react-icons/fa";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

const TYPING_IDLE_MS = 2000;

/**
 * Where the Deaf or non-speaking person writes what they want said.
 *
 * Nothing is spoken until they press Speak (or Enter), tap one of their phrases, or, if they
 * turned it on, tap a suggestion. Otherwise suggestions only fill the box: the person can edit
 * them, and a dismissed set is reported as rejected.
 */
export default function ComposeTray({
  onSpeak,
  onReject,
  onTyping,
  onRequestSuggestions,
  suggestions,
  llmAvailable,
  disabled,
  prefill = null, // { text, nonce, draft? }: fills the box (never speaks); a new nonce refills
  voices = [], // [{ id, name, description }] the person can choose from
  voiceId = null,
  onVoiceChange,
  signAvailable = false, // show the Sign button (sign_input flag)
  signOpen = false,
  onToggleSign,
  tapToSpeak = false, // tapping a suggestion speaks it (prefs.tapToSpeak)
  phraseBoard = null, // the <PhraseBoard> to show under the suggestions, or null
  phrasesOpen = false,
  onTogglePhrases,
  prefs = null, // { autoSuggest, tapToSpeak } shown in the reply settings, or null
  onPrefChange,
  settingsLink = true, // link to /conversation/speaking (accounts only)
}) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [draft, setDraft] = useState(null); // suggestion the text started from
  const typingRef = useRef(false);
  const idleTimer = useRef(null);
  const inputRef = useRef(null);

  const setTyping = (value) => {
    if (typingRef.current === value) return;
    typingRef.current = value;
    onTyping?.(value);
  };

  useEffect(() => () => clearTimeout(idleTimer.current), []);

  useEffect(() => {
    if (!prefill?.text) return;
    setText(prefill.text);
    // A sign draft moved here to be edited keeps its draft, so the edit is counted as one.
    setDraft(prefill.draft || null);
    inputRef.current?.focus();
  }, [prefill?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleChange = (event) => {
    setText(event.target.value);
    setTyping(Boolean(event.target.value));
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setTyping(false), TYPING_IDLE_MS);
  };

  const speak = () => {
    const value = text.trim();
    if (!value || disabled) return;
    onSpeak({ text: value, draft });
    setText("");
    setDraft(null);
    clearTimeout(idleTimer.current);
    setTyping(false);
    inputRef.current?.focus();
  };

  const pickSuggestion = (item) => {
    const picked = { text: item.text, draftId: suggestions?.draftId || null, ...(suggestions?.auto ? { auto: true } : {}) };
    if (tapToSpeak && !disabled) {
      // The person asked for one tap to speak a suggestion; it still counts as accepted.
      onSpeak({ text: item.text, draft: picked });
      setText("");
      setDraft(null);
      return;
    }
    setText(item.text);
    setDraft(picked);
    inputRef.current?.focus();
  };

  const dismissSuggestions = () => {
    (suggestions?.items || []).forEach((item) =>
      onReject?.({ text: item.text, draftId: suggestions?.draftId || null })
    );
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      speak();
    } else if (event.key === "Escape") {
      setText("");
      setDraft(null);
      setTyping(false);
    }
  };

  const items = suggestions?.items || [];
  const notices = suggestions?.notices || [];

  const voicePicker = voices.length > 1 && onVoiceChange && (
    <Select
      size="large"
      value={voiceId}
      onChange={onVoiceChange}
      aria-label={t("conversation.voice", "Voice")}
      popupMatchSelectWidth={false}
      options={voices.map((v) => ({ value: v.id, label: v.name, title: v.description || v.name }))}
    />
  );

  const settingsPanel = prefs && onPrefChange && (
    <div className="conv-reply-settings">
      {voicePicker && (
        <label className="conv-reply-setting-voice">
          <span>{t("conversation.voiceSetting", "The voice that speaks for you")}</span>
          {voicePicker}
        </label>
      )}
      {llmAvailable && (
        <label className="conv-reply-setting">
          <Switch size="small" checked={prefs.autoSuggest} onChange={(v) => onPrefChange("autoSuggest", v)} />
          <span>{t("speaking.autoSuggest", "Suggest replies after the other person speaks")}</span>
        </label>
      )}
      {llmAvailable && (
        <label className="conv-reply-setting">
          <Switch size="small" checked={prefs.tapToSpeak} onChange={(v) => onPrefChange("tapToSpeak", v)} />
          <span>{t("speaking.tapToSpeak", "Tap a suggestion to say it right away")}</span>
        </label>
      )}
      {settingsLink && (
        <Link to="/conversation/speaking" className="conv-reply-setting-link">
          {t("speaking.moreSettings", "My phrases, voice and About me")}
        </Link>
      )}
    </div>
  );

  return (
    <div className="conv-tray">
      {(items.length > 0 || notices.length > 0) && (
        <div className="conv-chips" role="group" aria-label={t("conversation.suggestions", "Suggested replies")}>
          {tapToSpeak && (
            <span className="conv-chips-note">{t("speaking.tapSays", "Tap to say:")}</span>
          )}
          {notices.map((code) => {
            // Each code the API sends has its own words; an unknown code is not shown with
            // another code's message.
            const text = {
              note_conflict: t("speaking.noteConflict", "Your About me note says two different things about this. Check it before you answer."),
              note_stale: t("speaking.noteStale", "Your About me note was last changed a while ago. Check it is still true."),
              note_skipped: t(
                "speaking.noteSkipped",
                "Your About me note has other lines about this that are not offered here (only sentences that start with I or My are). Check your note before you answer.",
              ),
              note_withheld: t(
                "speaking.noteWithheld",
                "Your About me note is not offered here, because this asks you to agree to something or decide now. Answer in your own words.",
              ),
            }[code];
            return text ? (
              <p key={code} className="conv-chips-notice" role="status">
                {text}
              </p>
            ) : null;
          })}
          {items.map((item) => (
            <Button
              key={item.text}
              className={`conv-chip${item.source === "note" ? " conv-chip-note" : ""}`}
              icon={tapToSpeak ? <SoundOutlined aria-hidden /> : undefined}
              onClick={() => pickSuggestion(item)}
            >
              {item.text}
              {item.source === "note" && (
                <span className="conv-chip-source">
                  {t("speaking.fromNote", "From your note")}
                  {item.note_updated ? ` (${item.note_updated})` : ""}
                </span>
              )}
            </Button>
          ))}
          <Button icon={<CloseOutlined />} onClick={dismissSuggestions} aria-label={t("conversation.notThese", "Not these")}>
            {t("conversation.notThese", "Not these")}
          </Button>
        </div>
      )}
      {phrasesOpen && phraseBoard}
      <Input.TextArea
        ref={inputRef}
        value={text}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        autoSize={{ minRows: 2, maxRows: 5 }}
        maxLength={1000}
        placeholder={t("conversation.typeHere", "Type what you want to say")}
        aria-label={t("conversation.typeHere", "Type what you want to say")}
        disabled={disabled}
      />
      <div className="conv-tray-row">
        <Button
          type="primary"
          size="large"
          className="conv-speak-btn"
          icon={<SoundOutlined />}
          onClick={speak}
          disabled={disabled || !text.trim()}
        >
          {t("conversation.speak", "Speak")}
        </Button>
        {signAvailable && onToggleSign && (
          <Button
            size="large"
            icon={<FaSignLanguage aria-hidden />}
            onClick={onToggleSign}
            aria-pressed={signOpen}
            type={signOpen ? "primary" : "default"}
            ghost={signOpen}
          >
            {t("conversation.sign", "Sign")}
          </Button>
        )}
        {onTogglePhrases && (
          <Button
            size="large"
            icon={<AppstoreOutlined />}
            onClick={onTogglePhrases}
            aria-pressed={phrasesOpen}
            type={phrasesOpen ? "primary" : "default"}
            ghost={phrasesOpen}
          >
            {t("speaking.phrases", "Phrases")}
          </Button>
        )}
        {llmAvailable && (
          <Tooltip
            title={
              tapToSpeak
                ? t("speaking.suggestHintTap", "A suggestion is said when you tap it")
                : t("conversation.suggestHint", "Suggestions are never spoken until you press Speak")
            }
          >
            <Button size="large" icon={<BulbOutlined />} onClick={onRequestSuggestions} disabled={disabled}>
              {t("conversation.suggest", "Suggest replies")}
            </Button>
          </Tooltip>
        )}
        {voicePicker && !settingsPanel && (
          // Without the settings panel (no preferences), the voice stays on the row.
          <span className="conv-voice">
            <span aria-hidden="true">{t("conversation.voice", "Voice")}</span>
            {voicePicker}
          </span>
        )}
        {settingsPanel && (
          <Popover content={settingsPanel} trigger="click" placement="topRight">
            <Button
              size="large"
              icon={<SettingOutlined />}
              aria-label={t("speaking.replySettings", "Reply settings")}
            />
          </Popover>
        )}
        {draft && (
          <span className="conv-draft-note">
            {draft.modality === "sign"
              ? t("conversation.fromSigning", "From your signing")
              : t("conversation.fromSuggestion", "Edited from a suggestion")}
          </span>
        )}
      </div>
    </div>
  );
}
