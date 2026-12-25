import React, { useId } from "react";
import { Radio, Typography } from "antd";
import { useTranslation } from "react-i18next";
import { PRESETS, handsFreeAllowed, noticeEachTime, presetById, presetStartMode } from "../presets";

/** What a conversation with this preset opens with, in words. */
function opensWith(t, preset) {
  const mode = presetStartMode(preset);
  if (mode === "captions") {
    return t(
      "situation.opensCaptions",
      "It opens ready to read captions. The microphone starts only when you tap Start listening."
    );
  }
  if (mode === "phrases") return t("situation.opensPhrases", "It opens on your phrases.");
  return t("situation.opensType", "It opens on the typing box.");
}

/**
 * The situation a conversation is for (Deaf-first WP12, TM-COMM-010, flag situation_presets):
 * optional, none chosen to begin with. Under the choice the page says, before the conversation
 * starts, everything the preset changes, so nothing is different without the person having read
 * it: what it opens with, the ready sentences, and where it applies that nothing is spoken by
 * itself and that the reminder about interpreters is shown whole.
 *
 * @param {object} props
 * @param {string|null} props.value        the id of the chosen preset, or null
 * @param {(id: string|null) => void} props.onChange
 * @param {boolean} props.requests         the quick requests are on (flag phrase_board)
 */
export default function SituationPicker({ value = null, onChange, requests = false }) {
  const { t } = useTranslation();
  const headingId = useId();
  const preset = presetById(value);
  const name = (p) => t(`situation.${p.id}.name`, p.name);

  return (
    <div className="conv-situation">
      <Typography.Title level={2} className="tm-page-subtitle" id={headingId}>
        {t("situation.question", "What is it for? (optional)")}
      </Typography.Title>
      <div role="radiogroup" aria-labelledby={headingId}>
        <Radio.Group
          className="conv-situations"
          name="conv-situation"
          value={preset ? preset.id : ""}
          onChange={(event) => onChange?.(event.target.value || null)}
        >
          <Radio value="">{t("situation.none", "Nothing special")}</Radio>
          {PRESETS.map((p) => (
            <Radio key={p.id} value={p.id}>
              {name(p)}
            </Radio>
          ))}
        </Radio.Group>
      </div>
      <div className="conv-situation__about" role="status">
        {preset ? (
          <>
            <p className="conv-situation__where">
              <strong>{name(preset)}</strong>: {t(`situation.${preset.id}.where`, preset.where)}
            </p>
            <ul>
              <li>{opensWith(t, preset)}</li>
              <li>
                {t("situation.sentences", "Ready sentences for this come first on your phrases, for example:")}{" "}
                <q>{t(`situation.${preset.id}.phrase0`, preset.phrases[0])}</q>
              </li>
              {requests && <li>{t("situation.requests", "The quick requests come in an order that fits.")}</li>}
              {noticeEachTime(preset) && (
                <li>{t("situation.noticeWhole", "The reminder about interpreters is shown whole at the start.")}</li>
              )}
              {!handsFreeAllowed(preset) && (
                <li>
                  {t(
                    "situation.noHandsFree",
                    "On this device nothing is spoken by itself in this conversation. If you sign, you tap Speak each time. Your own setting stays as it is for other conversations, and on your other devices."
                  )}
                </li>
              )}
            </ul>
          </>
        ) : null}
        <p className="conv-situation__private">
          {preset
            ? t("situation.keptHere", "This choice is kept on this device only, for this conversation. It is not sent to TalkMotion.")
            : t("situation.noneHelp", "Choose one to start with phrases and an order that fit the place. You can leave it out.")}
        </p>
      </div>
    </div>
  );
}
