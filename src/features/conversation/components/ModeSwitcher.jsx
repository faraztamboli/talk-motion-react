import React from "react";
import { Radio } from "antd";
import { AppstoreOutlined, EditOutlined, ExpandOutlined, ReadOutlined } from "@ant-design/icons";
import { FaSignLanguage } from "react-icons/fa";
import { useTranslation } from "react-i18next";

/** The ways to take part, in the order of the row. "signs" only where signing is available. */
export const WORK_MODES = ["captions", "type", "phrases", "signs"];

/** The mode a conversation opens in: what was asked for, if it can be opened, else typing. */
export function initialWorkMode(startWith, { signAvailable = false } = {}) {
  if (startWith === "signs" && !signAvailable) return "type";
  return WORK_MODES.includes(startWith) ? startWith : "type";
}

/**
 * One row to move between reading captions, typing, the person's phrases and signing (Deaf-first
 * WP7, TM-COMM-004). It only chooses what is shown under the captions: the draft lives in the
 * conversation's draft store, so changing mode never loses it (TM-INV-011).
 *
 * A radio group, so a keyboard moves through it with the arrow keys and a screen reader says
 * "2 of 4". Every choice is words with an icon; the chosen one is not shown by colour alone
 * (antd fills it and the radio is checked).
 *
 * "Show" (WP8, TM-COMM-007) is the last choice: the reply as large as the screen allows, to hold
 * up to the other person. It opens over the conversation and comes back to the choice before it,
 * so it is chosen only while it is open (`mode` is "show" then).
 */
export default function ModeSwitcher({
  mode,
  onChange,
  signAvailable = false,
  showAvailable = false,
  draftKept = false,
  suggestionCount = 0,
}) {
  const { t } = useTranslation();
  const options = [
    { value: "captions", icon: <ReadOutlined aria-hidden />, label: t("conversation.modeCaptions", "Captions") },
    { value: "type", icon: <EditOutlined aria-hidden />, label: t("conversation.modeType", "Type") },
    { value: "phrases", icon: <AppstoreOutlined aria-hidden />, label: t("conversation.modePhrases", "Phrases") },
    ...(signAvailable ? [{ value: "signs", icon: <FaSignLanguage aria-hidden />, label: t("conversation.modeSigns", "Signs") }] : []),
    ...(showAvailable
      ? [{
          value: "show",
          icon: <ExpandOutlined aria-hidden />,
          label: t("conversation.modeShow", "Show"),
          // the short word is what fits a phone; a screen reader hears what it does
          more: t("conversation.modeShowMore", "my words large"),
        }]
      : []),
  ];
  return (
    <div className={`conv-modes${options.length > 3 ? " conv-modes--many" : ""}${options.length > 4 ? " conv-modes--five" : ""}`}>
      <Radio.Group
        className="conv-modes__row"
        optionType="button"
        buttonStyle="solid"
        size="large"
        value={mode}
        onChange={(e) => onChange(e.target.value)}
        // One name for all of them: that is what makes the browser treat them as one group, so
        // Tab stops once (on the chosen one) and the arrow keys move along the row.
        name="conv-work-mode"
        // this antd version passes role and aria-* through but does not set the role itself
        role="radiogroup"
        aria-label={t("conversation.modes", "How to take part")}
      >
        {options.map((o) => (
          <Radio.Button key={o.value} value={o.value}>
            {o.icon}{" "}
            <span>
              {o.label}
              {o.more && <span className="tm-visually-hidden"> {o.more}</span>}
            </span>
          </Radio.Button>
        ))}
      </Radio.Group>
      {/* While reading captions the typing box is away: say that the words are still there. */}
      {mode === "captions" && (draftKept || suggestionCount > 0) && (
        <p className="conv-modes__note" role="status">
          {draftKept && t("conversation.draftKept", "Your draft is kept. Choose Type to go on with it.")}
          {draftKept && suggestionCount > 0 && " "}
          {suggestionCount > 0 &&
            t("conversation.suggestionsWaiting", "Suggested replies are under Type ({{count}}).", { count: suggestionCount })}
        </p>
      )}
    </div>
  );
}
