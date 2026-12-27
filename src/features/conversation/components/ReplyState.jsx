import React from "react";
import PropTypes from "prop-types";
import { DownOutlined, InfoCircleOutlined, WarningOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { toldAbout, whatBecame } from "./UndeliveredSpeech";

/**
 * What became of the last words, or of the connection, in one line right above the typing box
 * (found on an Android emulator by the reviewer, 2026-12-27). The notices that say it in full are
 * above the captions. With the on-screen keyboard open that part of the page is off the screen, on
 * every phone: Speak emptied the box, and nothing that could be seen said why.
 *
 * The browser keeps the typing box on the screen while somebody writes, so what stands on it is
 * seen too. A press goes to the full notice, where the choices are. The line is not a live region:
 * the notice is one, and says the same.
 *
 * Only one thing fits. Words that are not said, or may not have been, come before those this device
 * has finished saying: they still need a decision. While it says others, they are counted.
 *
 * @param {object[]} props.entries  the words that wait or were not said (UndeliveredSpeech)
 * @param {object|null} props.saidHere  { text, state } said by this device's own voice
 * @param {string|null} props.connection  "lost", "here" (this device speaks meanwhile), "closed",
 *   "ended", "full", or null
 * @param {string|null} props.error  what the server said went wrong (after "Suggest replies", say)
 * @param {(which: "here"|"words"|"connection"|"error") => void} props.onShow
 */
export default function ReplyState({ entries, saidHere, connection, error, onShow }) {
  const { t } = useTranslation();
  const told = toldAbout(entries);
  const newest = told[told.length - 1];
  let which = "connection";
  let words = null;
  let said;
  let calm = false;
  if (saidHere && !(newest && saidHere.state === "said")) {
    which = "here";
    words = saidHere.text;
    calm = saidHere.state !== "failed";
    said = {
      saying: t("offline.sayingHere", "This device is saying it…"),
      said: t("offline.lineSaidHere", "Said by this device, not in the conversation."),
      failed: t("offline.notSaidHereNoBox", "This device could not say it."),
    }[saidHere.state];
  } else if (newest) {
    which = "words";
    words = newest.payload.text;
    calm = newest.state === "sending";
    said = whatBecame(t, newest);
  } else if (connection) {
    calm = connection === "ended";
    said = {
      lost: t("conversation.lineLost", "No connection. TalkMotion tries again by itself."),
      here: t("offline.lineHere", "No connection. This device says your words itself."),
      closed: t("conversation.lineClosed", "No connection. Reload the page to try again."),
      ended: t("conversation.lineEnded", "This conversation has ended."),
      full: t("group.lineFull", "You are not in the conversation: it is full."),
    }[connection];
  } else if (error) {
    which = "error";
    said = error;
  }
  if (!said) return null;
  const others = told.length - (which === "words" ? 1 : 0);
  return (
    <button type="button" className={`conv-reply-state${calm ? "" : " is-warning"}`} onClick={() => onShow(which)}>
      {calm ? <InfoCircleOutlined aria-hidden /> : <WarningOutlined aria-hidden />}
      <span className="conv-reply-state__what">
        <span>{words ? `${said} “${words}”` : said}</span>
      </span>
      {others > 0 && <span className="conv-reply-state__more">{t("conversation.lineMore", "and {{count}} more", { count: others })}</span>}
      <span className="tm-visually-hidden">{t("conversation.lineGo", "Go to the notice")}</span>
      <DownOutlined aria-hidden rotate={180} />
    </button>
  );
}

ReplyState.propTypes = {
  entries: PropTypes.array.isRequired,
  saidHere: PropTypes.shape({ text: PropTypes.string, state: PropTypes.string }),
  connection: PropTypes.oneOf(["lost", "here", "closed", "ended", "full"]),
  error: PropTypes.string,
  onShow: PropTypes.func.isRequired,
};
