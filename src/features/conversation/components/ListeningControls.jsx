import React from "react";
import PropTypes from "prop-types";
import { Button, Select } from "antd";
import { AudioMutedOutlined, AudioOutlined, CameraOutlined, MobileOutlined, SoundOutlined, UserOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { LISTEN_MODES, micText, otherMicText } from "../channels";

/**
 * What this device is doing right now, always on screen (AUD-3): microphone, camera, speaking
 * aloud, how their words are shown, and what the other phones said about their microphones.
 * Each line is an icon plus words, never colour alone. Not a live region: the microphone's
 * changes are announced once by the status line under the Listen switch.
 */
export function ChannelStrip({ mic, signAvailable, signing, speaking, theirWords, others = [] }) {
  const { t } = useTranslation();
  const items = [
    {
      id: "mic",
      icon: mic.state === "listening" ? <AudioOutlined aria-hidden /> : <AudioMutedOutlined aria-hidden />,
      label: t("audio.channelMic", "Microphone"),
      value: micText(mic, t),
      on: mic.state === "listening",
    },
  ];
  if (signAvailable) {
    items.push({
      id: "camera",
      icon: <CameraOutlined aria-hidden />,
      label: t("audio.channelCamera", "Camera"),
      value: signing ? t("audio.cameraOn", "Reading your signs") : t("audio.cameraOff", "Off"),
      on: signing,
    });
  }
  items.push({
    id: "voice",
    icon: <SoundOutlined aria-hidden />,
    label: t("audio.channelVoice", "Speaking aloud"),
    value: speaking ? t("audio.voiceNow", "Now") : t("audio.voiceQuiet", "Not now"),
    on: Boolean(speaking),
  });
  items.push({
    id: "theirs",
    icon: <UserOutlined aria-hidden />,
    label: t("audio.channelTheirWords", "Their words"),
    value: theirWords === "avatar" ? t("audio.theirCaptionsAvatar", "Captions and avatar") : t("audio.theirCaptions", "Captions"),
    on: true,
  });
  others.forEach((o) => {
    const text = otherMicText(o.entry, t);
    if (!text) return;
    items.push({
      id: `other-${o.participantId}`,
      icon: <MobileOutlined aria-hidden />,
      label: `${t("audio.micOf", "Microphone of")} ${o.name}`,
      value: text,
      on: o.entry.state === "listening",
    });
  });
  return (
    <ul className="conv-channels" aria-label={t("audio.channelsLabel", "What this device is doing")}>
      {items.map((item) => (
        <li key={item.id} className={`conv-channel${item.on ? " is-on" : ""}`} data-channel={item.id}>
          {item.icon}
          <span className="conv-channel__label">{item.label}:</span> <span className="conv-channel__value">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}

ChannelStrip.propTypes = {
  mic: PropTypes.shape({ state: PropTypes.string, reason: PropTypes.string }).isRequired,
  signAvailable: PropTypes.bool,
  signing: PropTypes.bool,
  speaking: PropTypes.object,
  theirWords: PropTypes.string,
  others: PropTypes.arrayOf(PropTypes.shape({ participantId: PropTypes.string, name: PropTypes.string, entry: PropTypes.object })),
};

/** How this device listens: chosen once, kept on the device, changed here in one step. */
export function ListenModePicker({ value, onChange, signAvailable }) {
  const { t } = useTranslation();
  const labels = {
    together: t("audio.modeTogether", "Listen all the time"),
    turns: signAvailable ? t("audio.modeTurns", "Pause listening while I sign") : t("audio.modeTurnsNoSign", "Pause listening while I sign (signing is not on here)"),
    signing_only: t("audio.modeSigningOnly", "Signing only: don't listen"),
  };
  const help = {
    together: t("audio.helpTogether", "Speech is captioned even while you sign or vocalise. Sounds that are not words are not signed."),
    turns: t("audio.helpTurns", "While the sign camera is open, this device does not listen. Speech said during that time is not captioned."),
    signing_only: t("audio.helpSigningOnly", "This device never turns sound into captions or signs, unless you turn listening on for this conversation."),
  };
  return (
    <div className="conv-listen-mode">
      <label htmlFor="conv-listen-mode">{t("audio.modeLabel", "How this device listens")}</label>
      <Select
        id="conv-listen-mode"
        value={value}
        onChange={onChange}
        options={LISTEN_MODES.map((m) => ({ value: m, label: labels[m] }))}
        aria-describedby="conv-listen-mode-help"
        popupMatchSelectWidth={false}
      />
      <p id="conv-listen-mode-help" className="conv-listen-mode__help">
        {help[value]}
      </p>
    </div>
  );
}

ListenModePicker.propTypes = { value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired, signAvailable: PropTypes.bool };

/** In signing-only mode: the one explicit way to listen anyway, for this conversation. */
export function ListenAnyway({ onListen }) {
  const { t } = useTranslation();
  return (
    <Button size="small" icon={<AudioOutlined aria-hidden />} onClick={onListen}>
      {t("audio.listenAnyway", "Listen in this conversation")}
    </Button>
  );
}

ListenAnyway.propTypes = { onListen: PropTypes.func.isRequired };
