import React, { useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Button, Radio, Switch } from "antd";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import MetaDecorator from "../../components/MetaDecorator";
import { notices } from "../../components/accessibility/notices";
import { useTheme } from "../../theme/ThemeProvider";
import { defaultPrefs, diff, getPath, sameValue, withChange } from "./prefs";
import {
  getPreferencesStatus,
  setPreferences,
  setPreview,
  usePreferencesStatus,
  useSavedPreferences,
} from "./store";
import "./accessibility.css";

/**
 * Accessibility settings (Deaf-first WP3, flag `preferences`): /me/accessibility.
 *
 * Every choice shows at once, across the whole app, as a preview; nothing is kept until Save.
 * Discard, or leaving the page, puts everything back. Each setting has its own Reset (back to
 * its default, also only kept on Save), and Reset all does the same for the whole page.
 * Everything works with the keyboard: radio groups move with the arrow keys, and the signer's
 * corner is chosen with buttons, never by dragging.
 *
 * Each section has an id (#text-size, #caption-size, ...) so search and links can open it.
 */

const DEFAULTS = defaultPrefs();
const canVibrate = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

function Setting({ id, title, help, path, value, onReset, children }) {
  const { t } = useTranslation();
  const isDefault = sameValue(value, getPath(DEFAULTS, path));
  return (
    <section className="tm-a11y__setting" id={id} aria-labelledby={`${id}-title`} tabIndex={-1}>
      <div className="tm-a11y__setting-head">
        <h3 id={`${id}-title`} className="tm-a11y__setting-title">
          {title}
        </h3>
        <Button
          type="link"
          className="tm-a11y__reset"
          disabled={isDefault}
          onClick={() => onReset(path)}
          aria-label={t("a11y.resetOne", "Reset {{name}} to its default", { name: title })}
        >
          {t("a11y.reset", "Reset")}
        </Button>
      </div>
      {help && (
        <p className="tm-a11y__help" id={`${id}-help`}>
          {help}
        </p>
      )}
      <div className="tm-a11y__control">{children}</div>
    </section>
  );
}

Setting.propTypes = {
  id: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  help: PropTypes.node,
  path: PropTypes.string.isRequired,
  value: PropTypes.any,
  onReset: PropTypes.func.isRequired,
  children: PropTypes.node,
};

function Choices({ id, value, options, onChange }) {
  return (
    <div role="radiogroup" aria-labelledby={`${id}-title`} aria-describedby={`${id}-help`}>
      <Radio.Group
        name={id}
        optionType="button"
        buttonStyle="solid"
        value={value === null ? "__none" : value}
        onChange={(e) => onChange(e.target.value === "__none" ? null : e.target.value)}
        className="tm-a11y__choices"
      >
        {options.map((o) => (
          <Radio.Button key={String(o.value)} value={o.value === null ? "__none" : o.value}>
            {o.label}
          </Radio.Button>
        ))}
      </Radio.Group>
    </div>
  );
}

Choices.propTypes = {
  id: PropTypes.string.isRequired,
  value: PropTypes.any,
  options: PropTypes.arrayOf(PropTypes.shape({ value: PropTypes.any, label: PropTypes.node })).isRequired,
  onChange: PropTypes.func.isRequired,
};

function Toggle({ id, checked, onChange, disabled = false }) {
  return (
    <Switch
      checked={checked}
      onChange={onChange}
      disabled={disabled}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-help`}
    />
  );
}

Toggle.propTypes = {
  id: PropTypes.string.isRequired,
  checked: PropTypes.bool,
  onChange: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
};

/** A small picture of a video with its caption and signer, drawn from the draft. */
function Preview({ prefs }) {
  const { t } = useTranslation();
  const a = prefs.accessibility;
  const sw = a.signer_window;
  return (
    <div className="tm-a11y__preview" aria-label={t("a11y.previewLabel", "Preview")} role="group">
      <h2 className="tm-a11y__preview-title">{t("a11y.preview", "Preview")}</h2>
      <p className="tm-a11y__preview-text">
        {t(
          "a11y.previewText",
          "This is how text reads in TalkMotion. Menus, buttons and pages follow the text size and line spacing."
        )}
      </p>
      <div
        className={`tm-a11y__video is-${sw.mode}`}
        data-caption-size={a.caption_size || "m"}
        data-caption-position={a.caption_position}
        aria-hidden="true"
      >
        <div className="tm-a11y__video-stage">
          {a.captions_on_videos && (
            <span className="tm-a11y__caption">{t("a11y.sampleCaption", "Captions look like this.")}</span>
          )}
          {sw.visible && sw.mode === "pip" && <span className={`tm-a11y__signer is-${sw.size} is-${sw.corner}`} />}
        </div>
        {sw.visible && sw.mode === "side" && <span className="tm-a11y__signer is-side" />}
      </div>
      <p className="tm-a11y__preview-note">
        {sw.visible
          ? t("a11y.signerShown", "Signer: {{size}}, {{where}}.", {
              size: { s: t("a11y.small", "small"), m: t("a11y.medium", "medium"), l: t("a11y.large", "large") }[sw.size],
              where:
                sw.mode === "side"
                  ? t("a11y.beside", "beside the video")
                  : {
                      tl: t("a11y.topLeft", "top left"),
                      tr: t("a11y.topRight", "top right"),
                      bl: t("a11y.bottomLeft", "bottom left"),
                      br: t("a11y.bottomRight", "bottom right"),
                    }[sw.corner],
            })
          : t("a11y.signerHidden", "Signer hidden.")}
      </p>
    </div>
  );
}

Preview.propTypes = { prefs: PropTypes.object.isRequired };

/** What the saved line says. "Saved" only when the server confirmed it (R-3). */
export function statusText(status, t) {
  if (!status.account) return t("a11y.statusDevice", "Kept on this device.");
  if (status.state === "saving") return t("a11y.statusSaving", "Saving to your account…");
  if (status.state === "saved")
    return t("a11y.statusSaved", "Saved to your account. They apply on every device you sign in on.");
  if (status.state === "offline")
    return t("a11y.statusOffline", "Kept on this device. They will be saved to your account when the connection is back.");
  if (status.state === "rejected")
    return t(
      "a11y.statusRejected",
      "Not saved to your account: the server did not accept them. They are kept on this device."
    );
  return t("a11y.statusDevice", "Kept on this device.");
}

/**
 * The notice after Save, once the outcome is known (W-6). With an account it waits for the
 * server's answer: a refused or postponed save is never announced as saved.
 */
export function announceSave(state, t) {
  if (state === "saved") return notices.success(t("a11y.savedAccount", "Accessibility settings saved to your account."));
  if (state === "rejected")
    return notices.error(
      t("a11y.statusRejected", "Not saved to your account: the server did not accept them. They are kept on this device.")
    );
  if (state === "offline")
    return notices.warning(
      t("a11y.statusOffline", "Kept on this device. They will be saved to your account when the connection is back.")
    );
  return notices.success(t("a11y.savedDevice", "Accessibility settings saved on this device."));
}

function StatusLine() {
  const { t } = useTranslation();
  const status = usePreferencesStatus();
  const text = statusText(status, t);
  return (
    <p className="tm-a11y__status" role="status">
      {text}
    </p>
  );
}

export default function AccessibilityPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const { available: themesAvailable } = useTheme();
  const saved = useSavedPreferences();
  const [draft, setDraft] = useState(null);
  const current = draft || saved;
  const a = current.accessibility;
  const changes = useMemo(() => diff(saved, current), [saved, current]);
  const count = Object.keys(changes).length;
  const draftRef = useRef(null);
  draftRef.current = draft;
  const status = usePreferencesStatus();
  const awaitingSave = useRef(false);

  // Tell the outcome of Save once the account has answered (W-6).
  useEffect(() => {
    if (!awaitingSave.current || status.state === "saving") return;
    awaitingSave.current = false;
    announceSave(status.state, t);
  }, [status.state, t]);

  // Leaving the page drops the preview: nothing changes unless it was saved.
  useEffect(() => () => setPreview(null), []);

  // Open the section a link points at (#caption-size).
  useEffect(() => {
    const id = location.hash.replace(/^#/, "");
    if (!id) return;
    const el = globalThis.document?.getElementById(id);
    if (el) {
      el.scrollIntoView?.({ block: "start" });
      el.focus?.({ preventScroll: true });
    }
  }, [location.hash]);

  const change = (path, value) => {
    const next = withChange(draftRef.current || saved, path, value);
    setDraft(next);
    setPreview(next);
  };
  const reset = (path) => change(path, getPath(DEFAULTS, path));
  const resetAll = () => change("accessibility", DEFAULTS.accessibility);
  const discard = () => {
    setDraft(null);
    setPreview(null);
  };
  const save = () => {
    setPreferences(changes);
    setDraft(null);
    setPreview(null);
    const now = getPreferencesStatus();
    if (now.state === "saving") awaitingSave.current = true;
    else announceSave(now.state, t);
  };

  const sizes = [
    { value: "s", label: t("a11y.sizeS", "Small") },
    { value: "m", label: t("a11y.sizeM", "Standard") },
    { value: "l", label: t("a11y.sizeL", "Large") },
    { value: "xl", label: t("a11y.sizeXL", "Extra large") },
  ];
  const settingProps = (id, path) => ({ id, path, value: getPath(current, path), onReset: reset });

  return (
    <>
      <MetaDecorator
        title={t("a11y.metaTitle", "Accessibility - TalkMotion")}
        description={t("a11y.metaDesc", "Text size, captions, colours, motion and the signer window.")}
      />
      <div className="layout-bg mh-100vh tm-a11y">
        <h1 className="tm-a11y__title">{t("a11y.title", "Accessibility")}</h1>
        <p className="tm-a11y__intro">
          {t(
            "a11y.intro",
            "Changes show straight away so you can see them. Nothing is kept until you press Save; Discard puts everything back."
          )}
        </p>
        <StatusLine />

        <div className="tm-a11y__layout">
          <div className="tm-a11y__settings">
            <h2 className="tm-a11y__group">{t("a11y.groupText", "Text")}</h2>
            <Setting
              {...settingProps("text-size", "accessibility.text_size")}
              title={t("a11y.textSize", "Text size")}
              help={t("a11y.textSizeHelp", "Text across TalkMotion. Captions have their own size below.")}
            >
              <Choices id="text-size" value={a.text_size} options={sizes} onChange={(v) => change("accessibility.text_size", v)} />
            </Setting>
            <Setting
              {...settingProps("line-spacing", "accessibility.line_spacing")}
              title={t("a11y.lineSpacing", "Line spacing")}
              help={t("a11y.lineSpacingHelp", "More space between lines can make longer text easier to follow.")}
            >
              <Choices
                id="line-spacing"
                value={a.line_spacing}
                options={[
                  { value: "normal", label: t("a11y.spacingNormal", "Standard") },
                  { value: "relaxed", label: t("a11y.spacingRelaxed", "Wider") },
                  { value: "loose", label: t("a11y.spacingLoose", "Widest") },
                ]}
                onChange={(v) => change("accessibility.line_spacing", v)}
              />
            </Setting>

            <h2 className="tm-a11y__group">{t("a11y.groupCaptions", "Captions")}</h2>
            <Setting
              {...settingProps("caption-size", "accessibility.caption_size")}
              title={t("a11y.captionSize", "Caption size")}
              help={t(
                "a11y.captionSizeHelp",
                "Captions in conversations and videos. \"Each screen's own\" keeps today's sizes: students in a lesson get larger captions."
              )}
            >
              <Choices
                id="caption-size"
                value={a.caption_size}
                options={[{ value: null, label: t("a11y.screenDefault", "Each screen's own") }, ...sizes]}
                onChange={(v) => change("accessibility.caption_size", v)}
              />
            </Setting>
            <Setting
              {...settingProps("caption-position", "accessibility.caption_position")}
              title={t("a11y.captionPosition", "Captions on videos")}
              help={t("a11y.captionPositionHelp", "Where captions sit over a video.")}
            >
              <Choices
                id="caption-position"
                value={a.caption_position}
                options={[
                  { value: "bottom", label: t("a11y.bottom", "Bottom") },
                  { value: "top", label: t("a11y.top", "Top") },
                ]}
                onChange={(v) => change("accessibility.caption_position", v)}
              />
            </Setting>
            <Setting
              {...settingProps("captions-on-videos", "accessibility.captions_on_videos")}
              title={t("a11y.captionsOn", "Show captions on videos")}
              help={t("a11y.captionsOnHelp", "You can still turn them on or off on each video.")}
            >
              <Toggle id="captions-on-videos" checked={a.captions_on_videos} onChange={(v) => change("accessibility.captions_on_videos", v)} />
            </Setting>

            {themesAvailable && (
              <>
                <h2 className="tm-a11y__group">{t("a11y.groupColours", "Colours")}</h2>
                <Setting
                  {...settingProps("colours", "accessibility.theme")}
                  title={t("a11y.colours", "Screen colours")}
                  help={t("a11y.coloursHelp", "Follow your device, or always light or dark.")}
                >
                  <Choices
                    id="colours"
                    value={a.theme}
                    options={[
                      { value: "system", label: t("a11y.followDevice", "Same as my device") },
                      { value: "light", label: t("a11y.light", "Light") },
                      { value: "dark", label: t("a11y.dark", "Dark") },
                    ]}
                    onChange={(v) => change("accessibility.theme", v)}
                  />
                </Setting>
                <Setting
                  {...settingProps("contrast", "accessibility.contrast")}
                  title={t("a11y.contrast", "Contrast")}
                  help={t("a11y.contrastHelp", "High contrast: light text on black with strong edges. It replaces the screen colours while it is on.")}
                >
                  <Choices
                    id="contrast"
                    value={a.contrast}
                    options={[
                      { value: "standard", label: t("a11y.standard", "Standard") },
                      { value: "high", label: t("a11y.high", "High") },
                    ]}
                    onChange={(v) => change("accessibility.contrast", v)}
                  />
                </Setting>
              </>
            )}

            <h2 className="tm-a11y__group">{t("a11y.groupMotion", "Motion")}</h2>
            <Setting
              {...settingProps("motion", "accessibility.reduced_motion")}
              title={t("a11y.motion", "Reduce motion")}
              help={t("a11y.motionHelp", "Fewer animations and no sliding. Your device can ask for this too.")}
            >
              <Choices
                id="motion"
                value={a.reduced_motion}
                options={[
                  { value: "system", label: t("a11y.followDevice", "Same as my device") },
                  { value: "on", label: t("a11y.always", "Always") },
                ]}
                onChange={(v) => change("accessibility.reduced_motion", v)}
              />
            </Setting>

            <h2 className="tm-a11y__group">{t("a11y.groupSigner", "Signer on videos")}</h2>
            <Setting
              {...settingProps("signer-visible", "accessibility.signer_window.visible")}
              title={t("a11y.signerShow", "Show the signer")}
              help={t("a11y.signerShowHelp", "On videos that have a recorded signer.")}
            >
              <Toggle id="signer-visible" checked={a.signer_window.visible} onChange={(v) => change("accessibility.signer_window.visible", v)} />
            </Setting>
            <Setting
              {...settingProps("signer-layout", "accessibility.signer_window.mode")}
              title={t("a11y.signerLayout", "Where the signer shows")}
              help={t("a11y.signerLayoutHelp", "Over the video saves space; beside it keeps the whole picture clear.")}
            >
              <Choices
                id="signer-layout"
                value={a.signer_window.mode}
                options={[
                  { value: "pip", label: t("a11y.pip", "Over the video") },
                  { value: "side", label: t("a11y.side", "Beside the video") },
                ]}
                onChange={(v) => change("accessibility.signer_window.mode", v)}
              />
            </Setting>
            <Setting
              {...settingProps("signer-size", "accessibility.signer_window.size")}
              title={t("a11y.signerSize", "Signer size")}
              help={t("a11y.signerSizeHelp", "When the signer is over the video.")}
            >
              <Choices
                id="signer-size"
                value={a.signer_window.size}
                options={[
                  { value: "s", label: t("a11y.sizeS", "Small") },
                  { value: "m", label: t("a11y.sizeMed", "Medium") },
                  { value: "l", label: t("a11y.sizeL", "Large") },
                ]}
                onChange={(v) => change("accessibility.signer_window.size", v)}
              />
            </Setting>
            <Setting
              {...settingProps("signer-corner", "accessibility.signer_window.corner")}
              title={t("a11y.signerCorner", "Signer's corner")}
              help={t(
                "a11y.signerCornerHelp",
                "On a video you can also drag the signer, or select it and use the arrow keys."
              )}
            >
              <Choices
                id="signer-corner"
                value={a.signer_window.corner}
                options={[
                  { value: "tl", label: t("a11y.topLeftCap", "Top left") },
                  { value: "tr", label: t("a11y.topRightCap", "Top right") },
                  { value: "bl", label: t("a11y.bottomLeftCap", "Bottom left") },
                  { value: "br", label: t("a11y.bottomRightCap", "Bottom right") },
                ]}
                onChange={(v) => change("accessibility.signer_window.corner", v)}
              />
            </Setting>
            <Setting
              {...settingProps("signing", "accessibility.playback.signing")}
              title={t("a11y.signing", "Signing on videos")}
              help={t(
                "a11y.signingHelp",
                "Which signing plays first when a video has both. The avatar's signing is made by computer and may contain mistakes."
              )}
            >
              <Choices
                id="signing"
                value={a.playback.signing}
                options={[
                  { value: null, label: t("a11y.signingDefault", "Recorded signer first") },
                  { value: "signer", label: t("a11y.signingSigner", "Recorded signer") },
                  { value: "avatar", label: t("a11y.signingAvatar", "Avatar") },
                  { value: "off", label: t("a11y.signingOff", "Off") },
                ]}
                onChange={(v) => change("accessibility.playback.signing", v)}
              />
            </Setting>
            <Setting
              {...settingProps("keep-up", "accessibility.playback.avatar_keep_up")}
              title={t("a11y.keepUp", "Pause the video for the avatar")}
              help={t("a11y.keepUpHelp", "When the avatar needs to catch up with the captions.")}
            >
              <Toggle id="keep-up" checked={a.playback.avatar_keep_up} onChange={(v) => change("accessibility.playback.avatar_keep_up", v)} />
            </Setting>

            <h2 className="tm-a11y__group">{t("a11y.groupNotices", "Notices and alerts")}</h2>
            <Setting
              {...settingProps("notices", "accessibility.notices")}
              title={t("a11y.notices", "Notices")}
              help={t(
                "a11y.noticesHelp",
                "Errors and warnings always stay until you close them. You can keep every notice until you close it."
              )}
            >
              <Choices
                id="notices"
                value={a.notices}
                options={[
                  { value: "auto", label: t("a11y.noticesAuto", "Close short notices after a reading time") },
                  { value: "until_closed", label: t("a11y.noticesKeep", "Keep every notice until I close it") },
                ]}
                onChange={(v) => change("accessibility.notices", v)}
              />
            </Setting>
            <Setting
              {...settingProps("visual-alerts", "accessibility.visual_alerts")}
              title={t("a11y.visualAlerts", "Highlight new messages")}
              help={t("a11y.visualAlertsHelp", "A brief coloured edge around a conversation when the other person adds a message.")}
            >
              <Toggle id="visual-alerts" checked={a.visual_alerts} onChange={(v) => change("accessibility.visual_alerts", v)} />
            </Setting>
            <Setting
              {...settingProps("vibration", "accessibility.vibration")}
              title={t("a11y.vibration", "Vibrate for new messages")}
              help={
                canVibrate()
                  ? t("a11y.vibrationHelp", "On phones that can vibrate, when the other person adds a message.")
                  : t("a11y.vibrationNone", "This device or browser cannot vibrate, so this has no effect here.")
              }
            >
              <Toggle id="vibration" checked={a.vibration} onChange={(v) => change("accessibility.vibration", v)} />
            </Setting>
          </div>

          <aside className="tm-a11y__aside">
            <Preview prefs={current} />
          </aside>
        </div>

        <div className="tm-a11y__bar" role="region" aria-label={t("a11y.saveBar", "Save your changes")}>
          <p className="tm-a11y__bar-text" aria-live="polite">
            {count
              ? t("a11y.unsaved", "{{count}} changes are showing as a preview. Save keeps them; leaving this page discards them.", {
                  count,
                  defaultValue_one: "1 change is showing as a preview. Save keeps it; leaving this page discards it.",
                })
              : t("a11y.noChanges", "No unsaved changes.")}
          </p>
          <div className="tm-a11y__bar-actions">
            <Button type="primary" disabled={!count} onClick={save}>
              {t("a11y.save", "Save")}
            </Button>
            <Button disabled={!count} onClick={discard}>
              {t("a11y.discard", "Discard")}
            </Button>
            <Button onClick={resetAll} disabled={sameValue(a, DEFAULTS.accessibility)}>
              {t("a11y.resetAll", "Reset all accessibility settings")}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
