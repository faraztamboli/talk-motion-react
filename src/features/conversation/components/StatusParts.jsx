import React from "react";
import { Alert, Badge } from "antd";
import { AudioOutlined, EditOutlined, SoundOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

/** Socket state as words, not just a coloured dot. */
/**
 * @param {boolean} props.noInternet  Deaf-first WP15 (flag offline_mode): the device says it has
 *   no network at all. Then the words say so, and what that means here, and no longer
 *   "Reconnecting…" as if it were about to work.
 * @param {boolean} props.draftKept   WP15: what is being written survives a reload, so the
 *   advice to reload can say so.
 * @param {boolean} props.speakHere   WP15: while the connection is gone, Speak uses the device's
 *   own voice. Said here, before anyone taps it, with what that means for the conversation.
 * @param {boolean} props.endedAway   the conversation ended while this page had no connection:
 *   reloading does not help, so it is not advised.
 */
export function ConnectionBanner({ status, ended, noInternet = false, draftKept = false, speakHere = false, endedAway = false }) {
  const { t } = useTranslation();
  if (ended || status === "open" || status === "idle") return null;
  const map = {
    connecting: ["info", t("conversation.connecting", "Connecting…")],
    reconnecting: ["warning", t("conversation.reconnecting", "Connection lost. Reconnecting…")],
    closed: [
      "error",
      draftKept
        ? t("offline.disconnectedKept", "Disconnected. Reload the page to try again: what you are writing is kept.")
        : t("conversation.disconnected", "Disconnected. Reload the page to try again."),
    ],
  };
  let [type, message] = map[status] || map.connecting;
  if (endedAway) {
    type = "info";
    message = speakHere
      ? t("offline.endedAwaySpeakHere", "This conversation has ended. Speak uses this device's own voice: those words are not added to the conversation.")
      : t("conversation.endedAway", "This conversation has ended. Nothing more can be added to it.");
  } else if (noInternet && status !== "closed") {
    type = "warning";
    message = draftKept
      ? t("offline.convNoInternetKept", "No internet connection. Captions and speech have stopped. What you write is kept, and TalkMotion reconnects by itself.")
      : t("offline.convNoInternet", "No internet connection. Captions and speech have stopped. TalkMotion reconnects by itself.");
    if (speakHere) {
      message = t("offline.convNoInternetSpeakHere", "No internet connection. Captions have stopped. Until it is back, Speak uses this device's own voice: those words are not added to the conversation.");
    }
  } else if (speakHere) {
    message =
      status === "closed"
        ? t("offline.disconnectedSpeakHere", "Disconnected. Reload the page to try again. Until then, Speak uses this device's own voice: those words are not added to the conversation.")
        : t("offline.reconnectingSpeakHere", "Connection lost. Reconnecting… Until then, Speak uses this device's own voice: those words are not added to the conversation.");
  }
  const classes = ["conv-banner", noInternet ? "conv-no-internet" : "", speakHere ? "conv-speak-here" : ""].filter(Boolean).join(" ");
  return <Alert type={type} message={message} showIcon role="status" className={classes} />;
}

/**
 * The connection as an icon and a word, shown all the time with the `workspace` flag (Deaf-first
 * WP7). While it is not open, the banner under the header says more; this line stays short.
 * It stands where "You (here)" stood among the people, so it still says "You" (R42-W3): the
 * person sees themselves there, and the words themselves change, which a screen reader is told
 * about more reliably than a changed label. Words only, no icon: with one, "You: Online" takes
 * the header to a second row at 390 px, and the captions lose that room.
 */
export function ConnectionState({ status }) {
  const { t } = useTranslation();
  const map = {
    open: [t("conversation.connectionOnline", "Online"), "is-ok"],
    connecting: [t("conversation.connectingShort", "Connecting"), "is-waiting"],
    idle: [t("conversation.connectingShort", "Connecting"), "is-waiting"],
    reconnecting: [t("conversation.reconnectingShort", "Reconnecting"), "is-waiting"],
    closed: [t("conversation.connectionOffline", "Offline"), "is-off"],
  };
  const [words, state] = map[status] || map.connecting;
  // The banner already announces a lost connection; this line is not read out a second time.
  return (
    <span
      className={`conv-connection ${state}`}
      role="status"
      aria-hidden={status === "open" ? undefined : true}
    >
      {t("conversation.youShort", "You")}: {words}
    </span>
  );
}

export function ParticipantsBar({ participants, meId, connection = null, group = false }) {
  const { t } = useTranslation();
  // In a group (WP11) the people are in the list behind the "People" button, each with a number;
  // a row of every name would take the captions' room. This device's own entry stays here.
  const list = Object.values(participants).filter((p) => !group || p.participantId === meId);
  return (
    <div className="conv-participants" role="group" aria-label={t("conversation.participants", "People in this conversation")}>
      {list.map((p) => (
        // WP7: this device's own entry is its connection, in words with an icon. It takes the place
        // of "You (here)", which said the same by a green dot, so the header gets no wider and the
        // captions lose no room.
        connection && p.participantId === meId ? <ConnectionState key={p.participantId} status={connection} /> :
        <span key={p.participantId}>
          <Badge status={p.online ? "success" : "default"} />
          {p.participantId === meId ? t("conversation.you", "You") : p.displayName}{" "}
          <span className="conv-presence">
            ({p.online ? t("conversation.online", "here") : t("conversation.away", "away")})
          </span>
        </span>
      ))}
      {connection && !list.some((p) => p.participantId === meId) && <ConnectionState status={connection} />}
    </div>
  );
}

/**
 * Visual turn-taking: what is happening right now, in words and an icon. The "speaking for
 * you" state matters most: it is the only way a Deaf user knows the phone is talking.
 */
export function TurnIndicator({ speaking, talkingNames, typingNames, listening }) {
  const { t } = useTranslation();
  let className = "conv-turn";
  let icon = null;
  let text = "";
  if (speaking) {
    className += " is-speaking";
    icon = <SoundOutlined className="conv-turn-icon" aria-hidden />;
    text = `${t("conversation.speakingNow", "Speaking out loud")}: “${speaking.text}”`;
  } else if (talkingNames.length) {
    className += " is-other";
    icon = <AudioOutlined className="conv-turn-icon" aria-hidden />;
    text = t("conversation.isTalking", "{{names}} is talking…", { names: talkingNames.join(", ") });
  } else if (typingNames.length) {
    className += " is-other";
    icon = <EditOutlined className="conv-turn-icon" aria-hidden />;
    text = t("conversation.isTyping", "{{names}} is typing…", { names: typingNames.join(", ") });
  } else if (listening) {
    icon = <AudioOutlined aria-hidden />;
    text = t("conversation.listening", "Listening. Speech will appear as captions.");
  }
  if (!text) className += " is-idle"; // phones fold an idle line away (conversation.css)
  return (
    <div className={className} role="status" aria-live="polite">
      {icon}
      <span>{text}</span>
    </div>
  );
}
