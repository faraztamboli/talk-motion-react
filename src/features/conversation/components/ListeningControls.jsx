import React, { useId, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Button, Select } from "antd";
import {
  AudioMutedOutlined,
  AudioOutlined,
  CameraOutlined,
  DownOutlined,
  MobileOutlined,
  SoundOutlined,
  UpOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { LISTEN_MODES, micHardwareNote, micText, otherMicText } from "../channels";
import useCompactLayout from "../useCompactLayout";

/**
 * What this device is doing right now, always on screen (AUD-3): microphone, camera, speaking
 * aloud, how their words are shown, and what the other phones said about their microphones.
 * Each line is an icon plus words, never colour alone. Not a live region: the microphone's
 * changes are announced once by the status line under the Listen switch.
 */
export function ChannelStrip({ mic, hardware, cameraOn = false, signAvailable, signing, speaking, theirWords, others = [] }) {
  const { t } = useTranslation();
  const stillOn = hardware ? micHardwareNote(mic, hardware, t, { long: true }) : null;
  const items = [
    {
      id: "mic",
      icon: mic.state === "listening" ? <AudioOutlined aria-hidden /> : <AudioMutedOutlined aria-hidden />,
      label: t("audio.channelMic", "Microphone"),
      value: stillOn && mic.state !== "listening" ? `${micText(mic, t)}. ${stillOn}` : micText(mic, t),
      on: mic.state === "listening",
    },
  ];
  if (signAvailable || cameraOn) {
    items.push({
      id: "camera",
      icon: <CameraOutlined aria-hidden />,
      label: t("audio.channelCamera", "Camera"),
      // R-4: from the camera's own track. The sign panel starts the camera only after its own
      // tap, so an open panel is not a camera that is on.
      value: cameraOn
        ? t("audio.cameraOn", "On")
        : signing
          ? t("audio.cameraPanelOff", "Sign panel open, camera off")
          : t("audio.cameraOff", "Off"),
      on: cameraOn,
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
  hardware: PropTypes.shape({ hardwareOn: PropTypes.bool, recogniser: PropTypes.oneOf(["server", "browser"]) }),
  cameraOn: PropTypes.bool,
  signAvailable: PropTypes.bool,
  signing: PropTypes.bool,
  speaking: PropTypes.object,
  theirWords: PropTypes.string,
  others: PropTypes.arrayOf(PropTypes.shape({ participantId: PropTypes.string, name: PropTypes.string, entry: PropTypes.object })),
};

export function modeHelp(t) {
  return {
    together: t("audio.helpTogether", "Always: speech is captioned even while you sign or vocalise. Sounds that are not words are not signed."),
    turns: t("audio.helpTurns", "Turn by turn: while you sign to the camera, or this device speaks, it does not listen. Speech said then is not captioned."),
    signing_only: t("audio.helpSigningOnly", "Signing only: this device never turns sound into captions or signs, unless you choose to listen in this conversation."),
  };
}

/** How this device listens: chosen once, kept on the device, changed here in one step. */
export function ListenModePicker({ value, onChange, signAvailable }) {
  const { t } = useTranslation();
  const labels = {
    together: t("audio.modeTogether", "Listen all the time"),
    turns: signAvailable ? t("audio.modeTurns", "Pause listening while I sign") : t("audio.modeTurnsNoSign", "Pause listening while I sign (signing is not on here)"),
    signing_only: t("audio.modeSigningOnly", "Signing only: don't listen"),
  };
  const help = modeHelp(t);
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

/**
 * The conversation's audio controls in one compact bar (AUD-3, phones first): what the microphone
 * is doing, the one button that changes it (listen, pause, resume), how this device listens (one
 * tap between the three ways), and "More" for everything else. It sits under the captions and
 * never covers them. Nothing here turns a microphone on except the person's own tap.
 */
export function AudioBar({
  mic,
  hardware,
  cameraOn = false,
  canListen,
  cannotListenText,
  mode,
  onMode,
  signAvailable,
  onListen,
  onPause,
  onListenAnyway,
  level,
  others = [],
  channels,
  settings,
  notice,
  problems,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const listenedRef = useRef(false);
  if (mic.state === "listening") listenedRef.current = true;

  let action = null;
  if (canListen && mic.reason !== "ended" && mic.reason !== "unavailable") {
    if (mic.reason === "signing_only") {
      action = { label: t("audio.listenAnyway", "Listen in this conversation"), run: onListenAnyway, icon: <AudioOutlined aria-hidden /> };
    } else if (mic.reason === "blocked") {
      // Nothing to pause: the browser refused. Stop trying until the person allows it and taps again.
      action = { label: t("audio.stopTrying", "Stop trying to listen"), run: onPause, icon: <AudioMutedOutlined aria-hidden /> };
    } else if (mic.reason === "user") {
      action = listenedRef.current
        ? { label: t("audio.resume", "Resume listening"), run: onListen, icon: <AudioOutlined aria-hidden /> }
        : { label: t("audio.startListening", "Start listening"), run: onListen, icon: <AudioOutlined aria-hidden /> };
    } else {
      action = { label: t("audio.pause", "Pause listening"), run: onPause, icon: <AudioMutedOutlined aria-hidden /> };
    }
  }
  const quietOthers = others
    .map((o) => ({ ...o, text: otherMicText(o.entry, t) }))
    .filter((o) => o.text && o.entry.state !== "listening");
  const help = modeHelp(t);
  const stillOn = canListen && hardware ? micHardwareNote(mic, hardware, t) : null;
  // Phones (W-4): the bar is one status line and one row of buttons, so the captions keep the
  // screen. The way of listening is named in the status line and chosen in "More".
  const compact = useCompactLayout() !== null;
  const modes = [
    { value: "turns", label: t("audio.modeShortTurns", "Turn by turn") },
    { value: "together", label: t("audio.modeShortTogether", "Always") },
    { value: "signing_only", label: t("audio.modeShortSigningOnly", "Signing only") },
  ];
  const modePicker = canListen && (
    // Native radios: a named group for screen readers, arrow keys between the three ways,
    // and one tap to any of them.
    <fieldset className="conv-audio-bar__mode">
      <legend className="sr-only">{t("audio.modeLabel", "How this device listens")}</legend>
      {modes.map((option) => (
        <label key={option.value} className={`conv-audio-bar__option${mode === option.value ? " is-checked" : ""}`}>
          <input
            type="radio"
            name={`${panelId}-mode`}
            value={option.value}
            checked={mode === option.value}
            onChange={() => onMode(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
  const modeNow = modes.find((m) => m.value === mode)?.label;

  return (
    <section className="conv-audio-bar" aria-label={t("audio.barLabel", "Microphone and listening")}>
      <div className="conv-audio-bar__row">
        <span className={`conv-audio-bar__mic${mic.state === "listening" ? " is-on" : ""}`} role="status">
          {mic.state === "listening" ? <AudioOutlined aria-hidden /> : <AudioMutedOutlined aria-hidden />}
          <span>
            {t("audio.channelMic", "Microphone")}: {canListen ? micText(mic, t) : cannotListenText || micText(mic, t)}
            {stillOn && <span className="conv-audio-bar__hw"> · {stillOn}</span>}
            {compact && canListen && modeNow && <span className="conv-audio-bar__mode-now"> · {modeNow}</span>}
          </span>
          {level != null && (
            <span className="conv-mic-level" style={{ "--level": level }} aria-hidden="true">
              <span />
            </span>
          )}
        </span>
        {/* R-4: always in the bar, not only in More, whenever a camera track is live. */}
        <span className="conv-audio-bar__camera-status" role="status">
          {cameraOn && (
            <span className="conv-audio-bar__camera">
              <CameraOutlined aria-hidden /> {t("audio.cameraOnNow", "Camera on")}
            </span>
          )}
        </span>
        {action && (
          <Button className="conv-audio-bar__action" icon={action.icon} onClick={action.run}>
            {action.label}
          </Button>
        )}
        {!compact && modePicker}
        <Button
          type="text"
          className="conv-audio-bar__more"
          aria-expanded={open}
          aria-controls={panelId}
          icon={open ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}
          onClick={() => setOpen((v) => !v)}
        >
          {t("audio.more", "More")}
        </Button>
      </div>
      {quietOthers.length > 0 && (
        <p className="conv-audio-bar__others">
          {quietOthers.map((o) => (
            <span key={o.participantId}>
              <MobileOutlined aria-hidden /> {t("audio.micOf", "Microphone of")} {o.name}: {o.text}
            </span>
          ))}
        </p>
      )}
      {notice}
      {problems}
      <div id={panelId} className="conv-audio-bar__panel" hidden={!open}>
        {open && (
          <>
            {compact && modePicker}
            {settings}
            <ChannelStrip mic={mic} hardware={hardware} cameraOn={cameraOn} others={others} {...channels} />
            {canListen && <p className="conv-audio-bar__help">{help[mode]}</p>}
            {!signAvailable && canListen && mode === "turns" && (
              <p className="conv-audio-bar__help">{t("audio.turnsNoSign", "Signing to the camera is not on here, so turn by turn pauses only while this device speaks.")}</p>
            )}
            <p className="conv-audio-bar__help">
              {t(
                "audio.noRecording",
                "TalkMotion does not record or keep the sound. Captions are the speech recognition's words; words marked unclear are not saved. Your corrections are not sent to the other person; signing one sends its words to TalkMotion's sign service and OpenAI."
              )}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

AudioBar.propTypes = {
  mic: PropTypes.shape({ state: PropTypes.string, reason: PropTypes.string }).isRequired,
  hardware: PropTypes.shape({ hardwareOn: PropTypes.bool, recogniser: PropTypes.oneOf(["server", "browser"]) }),
  cameraOn: PropTypes.bool,
  canListen: PropTypes.bool,
  cannotListenText: PropTypes.string,
  mode: PropTypes.string.isRequired,
  onMode: PropTypes.func.isRequired,
  signAvailable: PropTypes.bool,
  onListen: PropTypes.func.isRequired,
  onPause: PropTypes.func.isRequired,
  onListenAnyway: PropTypes.func.isRequired,
  level: PropTypes.number,
  others: PropTypes.array,
  channels: PropTypes.object,
  settings: PropTypes.node,
  notice: PropTypes.node,
  problems: PropTypes.node,
};
