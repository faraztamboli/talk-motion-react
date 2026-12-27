import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Card, Input, Radio, Select, Space, Switch, Typography } from "antd";
import { HistoryOutlined, MessageOutlined } from "@ant-design/icons";
import { Link, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { useFlag } from "../../../hooks/useFlag";
import useStillHere from "../../../hooks/useStillHere";
import { useTranslation } from "react-i18next";
import { PERSONAL, chosenLocationValue, isPrivate, readLastSetup, startConversation, venueLocations } from "../setup";
import { roleWording } from "../roleWording";
import "../conversation.css";
import "../history.css";
import RelatedActions from "../../destinations/RelatedActions";
import SituationPicker from "../components/SituationPicker";

/** /conversation: start a conversation on this phone, or one a second phone can join. */
export default function ConversationStart() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const stillHere = useStillHere();
  const orgs = useSelector((state) => state.apiAuth?.user?.orgs);
  const destinations = useFlag("destinations");
  // Deaf-first WP7: functional wording, and the page opens on this device's last choices.
  const workspace = useFlag("workspace");
  // Deaf-first WP12: what the conversation is for (optional). Never taken from last time: a
  // conversation has a situation only when the person chose it for this one.
  const presets = useFlag("situation_presets");
  const quickRequests = useFlag("phrase_board");
  const [situation, setSituation] = useState(null);
  // Deaf-first WP13: "do not keep this conversation". Asked each time: never taken from last
  // time, and Home's one tap never starts one.
  const historyPrivacy = useFlag("history_privacy");
  const [notKept, setNotKept] = useState(false);
  const locations = useMemo(() => venueLocations(orgs), [orgs]);
  const [role, setRole] = useState("primary");
  const [mode, setMode] = useState("same_device");
  const [plainLanguage, setPlainLanguage] = useState(false);
  const [partnerLabel, setPartnerLabel] = useState("");
  const [location, setLocation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fromLastTime, setFromLastTime] = useState(false);
  const touched = useRef(false);
  const words = roleWording(t, workspace);

  // The flag arrives with the account, after the first render. The saved choices are put in once,
  // and never over something the person has already changed.
  useEffect(() => {
    if (!workspace || touched.current) return;
    const saved = readLastSetup();
    if (!saved) return;
    setRole(saved.role);
    setMode(saved.mode);
    setPlainLanguage(saved.plainLanguage);
    setLocation(saved.location);
    setFromLastTime(true);
  }, [workspace]);
  const chosen = (set) => (value) => {
    touched.current = true;
    set(value);
  };

  // Staff at one location start conversations for it unless they choose otherwise.
  const locationValue = chosenLocationValue(location, locations);
  const privateMode = isPrivate(locationValue, locations);
  // A conversation at a location is counted there and cannot be one that is not kept.
  const canNotKeep = Boolean(historyPrivacy) && locationValue === PERSONAL;

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      // Remembered as this device's last setup: for Home's one-tap start (`destinations`) and for
      // this page the next time (`workspace`). With both off nothing is written (R-7).
      const next = await startConversation(
        { role, mode, plainLanguage, partnerLabel, location: locationValue, notKept: canNotKeep && notKept },
        { locations, remember: Boolean(destinations || workspace), situation: presets ? situation : null, stillHere }
      );
      if (next) navigate(next.path, { state: next.state });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="conv-root" style={{ height: "auto" }}>
      <Card
        title={<h1 className="tm-card-title"><MessageOutlined aria-hidden /> {t("conversation.startTitle", "Start a conversation")}</h1>}
        extra={
          <Link to="/conversation/history">
            <HistoryOutlined /> {t("conversation.history", "My conversations")}
          </Link>
        }
      >
        <Space direction="vertical" size="large" style={{ width: "100%" }}>
          {fromLastTime && (
            <div className="conv-last-time" role="note">
              {t("conversation.fromLastTime", "These are the choices from last time on this device. Change any of them before you start.")}
            </div>
          )}

          <div>
            <Typography.Title level={2} className="tm-page-subtitle">{words.question}</Typography.Title>
            <Radio.Group className="conv-choice" value={role} onChange={(e) => chosen(setRole)(e.target.value)}>
              <Radio value="primary">
                <strong>{words.primary.label}</strong>
                <div>{words.primary.help}</div>
              </Radio>
              <Radio value="partner">
                <strong>{words.partner.label}</strong>
                <div>{words.partner.help}</div>
              </Radio>
            </Radio.Group>
          </div>

          <div>
            <Typography.Title level={2} className="tm-page-subtitle">{t("conversation.howMany", "How many phones?")}</Typography.Title>
            <Radio.Group className="conv-choice" value={mode} onChange={(e) => chosen(setMode)(e.target.value)}>
              <Radio value="same_device">
                <strong>{t("conversation.oneDevice", "Just this one")}</strong>
                <div>{t("conversation.oneDeviceHelp", "Share the screen with the other person.")}</div>
              </Radio>
              <Radio value="two_device">
                <strong>{t("conversation.twoDevices", "Two phones")}</strong>
                <div>{t("conversation.twoDevicesHelp", "The other person joins on their own phone with a code.")}</div>
              </Radio>
            </Radio.Group>
          </div>

          {mode === "same_device" && (
            <div>
              <Typography.Title level={2} className="tm-page-subtitle">
                <label htmlFor="conv-partner-label">
                  {t("conversation.partnerLabel", "Who are you talking to? (optional)")}
                </label>
              </Typography.Title>
              <Input
                id="conv-partner-label"
                size="large"
                maxLength={40}
                value={partnerLabel}
                onChange={(e) => setPartnerLabel(e.target.value)}
                placeholder={t("conversation.partnerLabelHint", "For example: Pharmacist")}
              />
              <Typography.Text type="secondary">
                {t("conversation.partnerLabelHelp", "Their words are labelled with this name. Otherwise: Other person.")}
              </Typography.Text>
            </div>
          )}

          {presets && <SituationPicker value={situation} onChange={setSituation} requests={quickRequests} />}

          {locations.length > 0 && (
            <div>
              <Typography.Title level={2} className="tm-page-subtitle">
                <label htmlFor="conv-location">{t("conversation.location", "For which location?")}</label>
              </Typography.Title>
              <Select
                id="conv-location"
                size="large"
                style={{ width: "100%" }}
                value={locationValue}
                onChange={chosen(setLocation)}
                options={[
                  ...locations.map((l) => ({ value: l.id, label: l.name })),
                  { value: PERSONAL, label: t("conversation.personalUse", "Just me (not for a location)") },
                ]}
              />
              <Typography.Text type="secondary">
                {t("conversation.locationHelp", "Counted in the location's monthly summary. What is said is never included.")}
              </Typography.Text>
              {privateMode && (
                <div className="conv-private-line" role="note">
                  {t(
                    "conversation.privateHelp",
                    "Private mode: what is said stays on TalkMotion's servers and these phones. Replies use the phone's own voice, suggestions and plain language are off, and the words are deleted shortly after the conversation ends."
                  )}
                </div>
              )}
            </div>
          )}

          {!privateMode && (
            <Space align="center">
              <Switch checked={plainLanguage} onChange={chosen(setPlainLanguage)} aria-label={t("conversation.plainToggle", "Plain-language captions")} />
              <span>
                <strong>{t("conversation.plainToggle", "Plain-language captions")}</strong>{" "}
                {t("conversation.plainToggleHelp", "(adds a simpler version of what is said, when available)")}
              </span>
            </Space>
          )}

          {canNotKeep && (
            <div className="conv-not-kept-choice">
              <label className="conv-check" htmlFor="conv-not-kept">
                <input
                  id="conv-not-kept"
                  type="checkbox"
                  checked={notKept}
                  onChange={(e) => setNotKept(e.target.checked)}
                  aria-describedby="conv-not-kept-help"
                />
                <strong>{t("conversation.notKeptChoice", "Do not keep this conversation")}</strong>
              </label>
              <div id="conv-not-kept-help" className="conv-not-kept-choice__help">
                {t(
                  "conversation.notKeptChoiceHelp",
                  "It is deleted for everyone in it a few minutes after it ends, with everything that was said. It will not be in your conversations afterwards. The other person is told too."
                )}{" "}
                <Link to="/me/privacy">{t("conversation.notKeptMore", "How long conversations are kept")}</Link>
              </div>
            </div>
          )}

          <Typography.Text type="secondary">
            {t(
              "conversation.interpreterStart",
              "For health, legal or money matters, ask for a qualified interpreter. TalkMotion helps when none is available."
            )}
          </Typography.Text>

          {error && <Alert type="error" showIcon message={error} />}

          <Button type="primary" size="large" className="conv-speak-btn" loading={busy} onClick={start}>
            {t("conversation.start", "Start")}
          </Button>
        </Space>
      </Card>
      <RelatedActions screen="conversation-start" />
    </div>
  );
}
