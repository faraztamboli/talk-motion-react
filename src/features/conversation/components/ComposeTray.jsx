import React, { useEffect, useRef, useState } from "react";
import { Button, Input, Popover, Select, Switch, Tooltip } from "antd";
import { AppstoreOutlined, BulbOutlined, CloseOutlined, EditOutlined, EyeInvisibleOutlined, SettingOutlined, SoundOutlined } from "@ant-design/icons";
import { FaSignLanguage } from "react-icons/fa";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import useCompactLayout from "../useCompactLayout";

const TYPING_IDLE_MS = 2000;

/** "Hide suggestions" lasts for this browser tab, so a phone keeps its screen for the captions. */
export const SUGGESTIONS_HIDDEN_KEY = "tm_conv_suggestions_hidden";

function readSuggestionsHidden() {
  try {
    return sessionStorage.getItem(SUGGESTIONS_HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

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
  replyState = null, // what became of the last words, right above the typing box (ReplyState)
  // Deaf-first WP7 (flag workspace): the conversation's draft store (draftStore.js). With it the
  // words are kept outside this tray, so nothing that closes or replaces the tray's parts loses
  // them, and the Sign and Phrases buttons are left to the mode row above.
  draftStore = null,
  // Deaf-first WP9 (flag phrase_board): on a phone, opening the phrases brings the board to the
  // top of the small scrolling area under the captions, so a tile is in view without scrolling.
  bringPhrasesIntoView = false,
  phrasesReady = true,
}) {
  const { t } = useTranslation();
  const trayRef = useRef(null);
  const [localText, setLocalText] = useState("");
  const [localDraft, setLocalDraft] = useState(null); // suggestion the text started from
  const stored = Boolean(draftStore);
  const text = stored ? draftStore.text : localText;
  const draft = stored ? draftStore.origin : localDraft;
  // A sign that was not recognised is left out of the words in the box (Deaf-first WP16).
  const gap = Boolean(text.trim()) && (stored ? draftStore.gap : draft?.leftOut > 0);
  const leftOutNote = t("signInput.leftOut", "A sign that was not recognised is left out here");
  const typed = (value) => (stored ? draftStore.type(value) : setLocalText(value));
  // Words put in the box, or the box emptied, by something other than typing.
  const fill = (value, origin) => {
    if (stored) return draftStore.replace(value, origin);
    setLocalText(value);
    setLocalDraft(origin);
    return undefined;
  };
  const afterSpeak = () => (stored ? draftStore.spoken() : fill("", null));
  const typingRef = useRef(false);
  const idleTimer = useRef(null);
  const inputRef = useRef(null);
  const [chipsHidden, setChipsHiddenState] = useState(readSuggestionsHidden);
  // A button that removes itself hands focus on, so the keyboard is never left on the page body
  // (W-5): Hide -> "Suggestions (n)", "Suggestions (n)" -> Hide (first in the row, the replies
  // next), "Not these" -> the typing box.
  const hideRef = useRef(null);
  const showRef = useRef(null);
  const focusNext = useRef(null);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    (target === "hide" ? hideRef : showRef).current?.focus();
  });
  // Phones: the typing box starts one line high and is placed next to the captions (W-4).
  const layout = useCompactLayout();
  const compact = layout !== null;

  useEffect(() => {
    if (!bringPhrasesIntoView || !phrasesOpen || !phrasesReady || !layout) return;
    const tray = trayRef.current;
    const board = tray?.querySelector?.(".sfm-board");
    const dock = tray?.closest?.(".conv-dock");
    if (!board || !dock) return;
    const dockTop = dock.getBoundingClientRect().top;
    if (layout === "portrait" && stored) {
      // the board is right under the typing box (see the order below): the tray goes to the top
      dock.scrollTop += tray.getBoundingClientRect().top - dockTop;
    } else if (layout === "portrait") {
      // without the row of ways to take part the board opens under the buttons, as it always
      // has: bringing it up would leave those buttons half behind the typing box
    } else {
      dock.scrollTop += board.getBoundingClientRect().top - dockTop;
    }
  }, [bringPhrasesIntoView, phrasesOpen, phrasesReady, layout, stored]);

  // Hiding only folds the row away: the suggestions, the typed text and the conversation stay.
  const setChipsHidden = (value) => {
    setChipsHiddenState(value);
    try {
      if (value) sessionStorage.setItem(SUGGESTIONS_HIDDEN_KEY, "1");
      else sessionStorage.removeItem(SUGGESTIONS_HIDDEN_KEY);
    } catch {
      // blocked storage: hidden for this page only
    }
  };

  const requestSuggestions = () => {
    setChipsHidden(false); // asking for suggestions means wanting to see them
    onRequestSuggestions?.();
  };

  const setTyping = (value) => {
    if (typingRef.current === value) return;
    typingRef.current = value;
    onTyping?.(value);
  };

  const typingOff = useRef(null);
  typingOff.current = () => stored && setTyping(false);
  useEffect(
    () => () => {
      clearTimeout(idleTimer.current);
      // With the mode row the tray goes away while reading captions: "is typing" must not stay on.
      typingOff.current();
    },
    []
  );

  useEffect(() => {
    if (!prefill?.text) return;
    // The tray can come back (from reading captions) with the same prefill: it fills only once.
    if (stored && draftStore.prefillNonce === prefill.nonce) return;
    // A sign draft moved here to be edited keeps its draft, so the edit is counted as one.
    if (stored) draftStore.replace(prefill.text, prefill.draft || null, prefill.nonce);
    else fill(prefill.text, prefill.draft || null);
    inputRef.current?.focus();
  }, [prefill?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleChange = (event) => {
    typed(event.target.value);
    setTyping(Boolean(event.target.value));
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setTyping(false), TYPING_IDLE_MS);
  };

  const speak = () => {
    const value = text.trim();
    if (!value || disabled) return;
    onSpeak({ text: value, draft });
    afterSpeak();
    clearTimeout(idleTimer.current);
    setTyping(false);
    inputRef.current?.focus();
  };

  const pickSuggestion = (item) => {
    const picked = { text: item.text, draftId: suggestions?.draftId || null, ...(suggestions?.auto ? { auto: true } : {}) };
    // A fact confirmed long ago is read first: one tap puts it in the box, it does not say it.
    if (tapToSpeak && !disabled && !item.fact_stale) {
      // The person asked for one tap to speak a suggestion; it still counts as accepted.
      onSpeak({ text: item.text, draft: picked });
      // With the draft store, saying a suggestion leaves what the person was typing alone.
      if (!stored) afterSpeak();
      return;
    }
    fill(item.text, picked);
    inputRef.current?.focus();
  };

  const dismissSuggestions = () => {
    // Now, not on a later render: the row goes once the replies are cleared (W-5).
    inputRef.current?.focus();
    (suggestions?.items || []).forEach((item) =>
      onReject?.({ text: item.text, draftId: suggestions?.draftId || null })
    );
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      speak();
    } else if (event.key === "Escape") {
      fill("", null);
      setTyping(false);
    }
  };

  // What the draft store keeps besides the box itself: the text something replaced, and a sign
  // draft left behind when signing was closed. Each is shown in words with its own buttons.
  const keptRow = stored && (draftStore.previous || draftStore.held || draftStore.restored) && (
    <div className="conv-kept" role="group" aria-label={t("conversation.keptDrafts", "Kept for you")}>
      {draftStore.restored && (
        // Deaf-first WP15: the box (or the row below) holds words brought back after a reload.
        // Said in words, so nobody takes them for something new, or for something already sent.
        <div className="conv-kept__item conv-kept__restored">
          <EditOutlined aria-hidden />
          <span className="conv-kept__text">
            {t("offline.draftRestored", "Kept from before the page was reloaded. Not sent, and not said.")}
          </span>
          <Button
            onClick={() => {
              draftStore.seenRestored();
              inputRef.current?.focus();
            }}
          >
            {t("offline.draftRestoredOk", "OK")}
          </Button>
        </div>
      )}
      {draftStore.held && (
        <div className="conv-kept__item">
          <FaSignLanguage aria-hidden />
          <span className="conv-kept__text">
            {t("conversation.heldSign", "From your signing, not spoken:")} <q>{draftStore.held.text}</q>
            {draftStore.held.leftOut > 0 && <strong className="conv-kept__gap">{leftOutNote}</strong>}
          </span>
          <Button
            onClick={() => {
              const held = draftStore.held;
              draftStore.hold(null);
              draftStore.replace(held.text, held);
              inputRef.current?.focus();
            }}
          >
            {t("conversation.useHeldSign", "Put it in the box")}
          </Button>
          <Button
            onClick={() => {
              onReject?.(draftStore.held);
              draftStore.hold(null);
              inputRef.current?.focus();
            }}
          >
            {t("conversation.removeHeldSign", "Remove")}
          </Button>
        </div>
      )}
      {draftStore.previous && (
        <div className="conv-kept__item">
          <EditOutlined aria-hidden />
          <span className="conv-kept__text">
            {t("conversation.previousText", "What you typed before is kept:")} <q>{draftStore.previous.text}</q>
          </span>
          <Button
            onClick={() => {
              draftStore.putBack();
              inputRef.current?.focus();
            }}
          >
            {t("conversation.putBack", "Put it back")}
          </Button>
          <Button
            onClick={() => {
              draftStore.forgetPrevious();
              inputRef.current?.focus();
            }}
          >
            {t("conversation.forgetPrevious", "Forget it")}
          </Button>
        </div>
      )}
    </div>
  );

  const items = suggestions?.items || [];
  // What the API says about the person's About me note, or their confirmed facts (AI-15). Each code has its own words; a code this
  // page does not know is left out, never shown with another code's message.
  const notices = (suggestions?.notices || [])
    .map((code) => ({
      code,
      text: {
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
        fact_conflict: t("facts.conflict", "Your facts say different things about this, so they are not offered. Check them, and answer in your own words."),
        fact_too_many: t(
          "facts.tooMany",
          "You have more facts about this than can be shown here, so none of them is offered. Answer in your own words. One fact can name several things, for example all your medicines.",
        ),
        fact_more: t("facts.more", "You have more facts about this than are shown here."),
        fact_stale: t("facts.stale", "You confirmed this a while ago. Check that it is still right before you say it."),
        fact_withheld: t(
          "facts.withheld",
          "Your facts about this are not offered here, because this may ask you to agree to something or decide now. Answer in your own words.",
        ),
        fact_missing: t(
          "facts.missing",
          "Your About me note may say something about this, but you have no confirmed fact about it, so nothing is offered. Answer in your own words.",
        ),
      }[code],
    }))
    .filter((notice) => notice.text);
  // A notice can come without any reply to offer (note_withheld): it still needs the row.
  const hasChips = items.length > 0 || notices.length > 0;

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

  const chipsRow =
    hasChips &&
    !chipsHidden && (
      <div id="conv-chips" className="conv-chips" role="group" aria-label={t("conversation.suggestions", "Suggested replies")}>
        <Button
          ref={hideRef}
          className="conv-chips-hide"
          icon={<EyeInvisibleOutlined aria-hidden />}
          aria-expanded
          aria-controls="conv-chips"
          aria-label={t("conversation.hideSuggestions", "Hide suggestions")}
          onClick={() => {
            focusNext.current = "show";
            setChipsHidden(true);
          }}
        >
          {t("conversation.hide", "Hide")}
        </Button>
        {tapToSpeak && items.length > 0 && (
          <span className="conv-chips-note">{t("speaking.tapSays", "Tap to say:")}</span>
        )}
        {notices.map(({ code, text: notice }) => (
          <p key={code} className="conv-chips-notice" role="status">
            {notice}
          </p>
        ))}
        {items.map((item) => (
          <Button
            key={item.text}
            className={`conv-chip${item.source === "note" || item.source === "fact" ? " conv-chip-note" : ""}`}
            icon={tapToSpeak && !item.fact_stale ? <SoundOutlined aria-hidden /> : undefined}
            onClick={() => pickSuggestion(item)}
          >
            {item.text}
            {item.source === "note" && (
              <span className="conv-chip-source">
                {t("speaking.fromNote", "From your note")}
                {item.note_updated ? ` (${item.note_updated})` : ""}
              </span>
            )}
            {item.source === "fact" && (
              <span className="conv-chip-source">
                {item.fact_stale ? t("facts.labelOld", "Your fact, check it first") : t("facts.label", "Your confirmed fact")}
                {item.fact_confirmed ? ` (${item.fact_confirmed})` : ""}
              </span>
            )}
          </Button>
        ))}
        {items.length > 0 && (
          <Button icon={<CloseOutlined />} onClick={dismissSuggestions} aria-label={t("conversation.notThese", "Not these")}>
            {t("conversation.notThese", "Not these")}
          </Button>
        )}
      </div>
    );
  // The box and what is said about the last words are one piece: where the box is seen, so is that.
  const typingBox = (
    <div className="conv-typing">
      {replyState}
      <Input.TextArea
        ref={inputRef}
        value={text}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        autoSize={compact ? { minRows: 1, maxRows: 4 } : { minRows: 2, maxRows: 5 }}
        maxLength={1000}
        placeholder={t("conversation.typeHere", "Type what you want to say")}
        aria-label={t("conversation.typeHere", "Type what you want to say")}
        disabled={disabled}
      />
    </div>
  );
  const buttonsRow = (
    <div className="conv-tray-row">
      <Button
        type="primary"
        size="large"
        className="conv-speak-btn"
        icon={<SoundOutlined aria-hidden="true" />}
        onClick={speak}
        disabled={disabled || !text.trim()}
      >
        {t("conversation.speak", "Speak")}
      </Button>
      {hasChips && chipsHidden && (
        <Button
          ref={showRef}
          size="large"
          className="conv-chips-show"
          aria-expanded={false}
          onClick={() => {
            focusNext.current = "hide";
            setChipsHidden(false);
          }}
        >
          {`${t("conversation.showSuggestions", "Suggestions")}${items.length > 0 ? ` (${items.length})` : ""}`}
        </Button>
      )}
      {signAvailable && onToggleSign && !stored && (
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
      {onTogglePhrases && !stored && (
        <Button
          size="large"
          icon={<AppstoreOutlined aria-hidden />}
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
          <Button size="large" icon={<BulbOutlined />} onClick={requestSuggestions} disabled={disabled}>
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
      {gap && <strong className="conv-draft-note conv-draft-note--gap">{leftOutNote}</strong>}
    </div>
  );

  // What is on the screen from top to bottom is also the order in the page, so a keyboard and a
  // screen reader go through it in the order it is seen:
  //  - wider screens (unchanged): suggestions, phrases, typing box, buttons;
  //  - phones upright: the typing box right under the captions, then the buttons, suggestions and
  //    phrases, so with the on-screen keyboard open the newest caption is just above it (W-4);
  //  - phones on their side: suggestions, phrases, buttons, and the typing box at the bottom of
  //    the right-hand column, level with the newest caption on the left.
  // Keyed, so turning the phone moves the typing box without losing focus or the text.
  // The kept words (draft store only) stay next to the typing box, on the side away from the captions.
  const parts = { chips: chipsRow, phrases: phrasesOpen && phraseBoard, typing: typingBox, buttons: buttonsRow, kept: keptRow };
  // With the larger board and the row of ways to take part, a person who chose Phrases gets the
  // board right under the typing box (WP9); the buttons and suggestions follow it.
  const phrasesNext = bringPhrasesIntoView && stored && phrasesOpen;
  const order =
    layout === "portrait"
      ? phrasesNext
        ? ["typing", "phrases", "kept", "buttons", "chips"]
        : ["typing", "kept", "buttons", "chips", "phrases"]
      : layout === "landscape"
        ? ["chips", "phrases", "buttons", "kept", "typing"]
        : ["chips", "phrases", "kept", "typing", "buttons"];
  return (
    <div ref={trayRef} className={`conv-tray${layout ? ` conv-tray--${layout}` : ""}`}>
      {order.map((key) => (
        <React.Fragment key={key}>{parts[key]}</React.Fragment>
      ))}
    </div>
  );
}
