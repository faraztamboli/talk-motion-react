import React from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Space } from "antd";

/**
 * The words a person chose to say that the server has not answered for (REVIEW-R68, R68-W1),
 * each with what is known about it and what can be done. With no flag: whatever happens to the
 * connection, words are said, or they are here. What the states mean: hooks/speechOutbox.js.
 *
 * Words the server answers for at once (the ordinary case) are never shown here.
 *
 * With the flag offline_mode they also survive a reload (undeliveredStore.js). Then they say so, and
 * are said only when the person taps; in a conversation that leaves nothing on the device
 * (`leavesNothing`) the notice says that a reload loses them.
 */
export default function UndeliveredSpeech({ entries, connected, over, deviceVoice, offlineMode, leavesNothing = false, onSay, onSayOnDevice, onTakeBack, onDismiss }) {
  const { t } = useTranslation();
  const shown = entries.filter((e) => e.state !== "sending" || e.slow);
  if (!shown.length) return null;

  const onDevice = (entry, primary = false) =>
    deviceVoice && (
      <Button type={primary ? "primary" : "default"} onClick={() => onSayOnDevice(entry)}>
        {t("offline.sayOnDevice", "Say it on this device")}
      </Button>
    );

  const parts = (entry) => {
    switch (entry.state) {
      case "sending":
        return { type: "info", role: "status", message: t("conversation.stillSending", "Still sending. Not said yet.") };
      case "checking":
        return {
          type: "warning",
          role: "alert",
          message: t("conversation.notConfirmed", "This may not have been said."),
          more: t("conversation.notConfirmedText", "Checked when the connection is back."),
        };
      case "queued":
        return {
          type: "warning",
          role: "alert",
          message: t("offline.waitingTitle", "Not said yet: there is no connection."),
          more: deviceVoice
            ? t("offline.waitingText", "It is said if the connection is back within 10 seconds. Or this device can say it now, with its own voice.")
            : offlineMode
              ? t("offline.waitingTextNoVoice", "It is said if the connection is back within 10 seconds. This device has no voice of its own to say it.")
              : t("conversation.waitingText", "It is said if the connection is back within 10 seconds."),
          action: (
            <Space direction="vertical">
              {onDevice(entry, true)}
              <Button onClick={() => onTakeBack(entry)}>{t("offline.takeBack", "Do not say it")}</Button>
            </Space>
          ),
        };
      case "unheard":
        // Not offered on the device's own voice: that says words outside the conversation, and
        // these are in it.
        return {
          type: "warning",
          role: "alert",
          message: t("conversation.unheardTitle", "This may not have been heard."),
          more: t("conversation.unheardText", "It is in the conversation, but the sound may not have played."),
          action: (
            <Space direction="vertical">
              {!over && (
                <Button type="primary" onClick={() => onSay(entry)} disabled={!connected}>
                  {t("conversation.sayItAgain", "Say it again")}
                </Button>
              )}
              <Button onClick={() => onDismiss(entry)}>{t("common.dismiss", "Dismiss")}</Button>
            </Space>
          ),
        };
      default: {
        const unknown = entry.state === "unknown";
        return {
          type: "warning",
          role: "alert",
          message: unknown
            ? t("conversation.unknownTitle", "This may not have been said: the connection dropped.")
            : entry.refused
              ? t("conversation.refusedTitle", "Not said: TalkMotion could not say it just now.")
              : t("conversation.unsentTitle", "Not said: the connection dropped."),
          action: (
            <Space direction="vertical">
              {!over && (
                <Button type="primary" onClick={() => onSay(entry)} disabled={!connected}>
                  {unknown ? t("conversation.sayItAgain", "Say it again") : t("conversation.sayItNow", "Say it now")}
                </Button>
              )}
              {!connected && onDevice(entry)}
              <Button onClick={() => onDismiss(entry)}>{t("common.dismiss", "Dismiss")}</Button>
            </Space>
          ),
        };
      }
    }
  };

  return shown.map((entry) => {
    const { type, role, message, more, action } = parts(entry);
    return (
      <Alert
        key={`${entry.id}-${entry.state}`}
        type={type}
        showIcon
        role={role}
        className={`conv-unsent conv-unsent--${entry.state}${entry.state === "queued" ? " conv-waiting" : ""}`}
        message={message}
        description={
          <>
            <q>{entry.payload.text}</q>
            {more && <span className="conv-waiting__more">{more}</span>}
            {entry.recovered && (
              <span className="conv-waiting__more">{t("offline.recoveredText", "From before this page was reloaded. It is said only if you choose to.")}</span>
            )}
            {offlineMode && leavesNothing && !over && (
              <span className="conv-waiting__more">{t("offline.notKeptOnDevice", "Not kept on this device: it is gone if this page is reloaded.")}</span>
            )}
          </>
        }
        action={action}
      />
    );
  });
}
