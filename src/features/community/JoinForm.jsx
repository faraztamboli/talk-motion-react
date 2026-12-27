import React, { useState } from "react";
import PropTypes from "prop-types";
import { Button, Input } from "antd";
import { useTranslation } from "react-i18next";
import { join } from "./api";
import { useReason } from "./words";

export function Rules({ rules }) {
  const { t } = useTranslation();
  return (
    <section>
      <h2>{t("community.rules.title", "The rules")}</h2>
      <ul>
        {rules.map((r) => (
          <li key={r.key}>{t(`community.rules.${r.key}`, r.text)}</li>
        ))}
      </ul>
      <p>
        {t(
          "community.rules.what",
          "Moderators are people who read reports. They can hide what breaks a rule, and stop someone from writing. They are not here all the time."
        )}
      </p>
    </section>
  );
}

Rules.propTypes = { rules: PropTypes.arrayOf(PropTypes.shape({ key: PropTypes.string, text: PropTypes.string })).isRequired };

/** Joining, or agreeing to rules that have changed. Neither box is ticked for the person. */
export default function JoinForm({ me, onJoined }) {
  const { t } = useTranslation();
  const reason = useReason();
  const [name, setName] = useState(me.name || "");
  const [adult, setAdult] = useState(false);
  const [agrees, setAgrees] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setError(t("community.join.needName", "Write the name people will see."));
    if (!adult) return setError(t("community.join.needAdult", "This community is only for people who are 18 or older."));
    if (!agrees) return setError(t("community.join.needRules", "Read the rules, and tick the box if you agree."));
    setBusy(true);
    setError(null);
    try {
      onJoined(await join(name.trim(), me.rules_version));
    } catch (err) {
      setError(reason(err));
      setBusy(false);
    }
    return undefined;
  };

  return (
    <form onSubmit={submit} className="community-box" noValidate>
      <h2>
        {me.name ? t("community.join.again", "The rules have changed") : t("community.join.title", "Join the community")}
      </h2>
      <Rules rules={me.rules} />
      <label className="community-field">
        {t("community.join.name", "Your name here")}
        <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </label>
      <p>
        {t(
          "community.join.nameNote",
          "Everyone in the community sees this name. They do not see your username, your e-mail address or the name in your account."
        )}
      </p>
      <label className="community-check">
        <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        <span>{t("community.join.adult", "I am 18 or older.")}</span>
      </label>
      <label className="community-check">
        <input type="checkbox" checked={agrees} onChange={(e) => setAgrees(e.target.checked)} />
        <span>{t("community.join.agree", "I have read the rules and will keep to them.")}</span>
      </label>
      <p>
        {t(
          "community.join.trust",
          "TalkMotion does not check anyone's age or name. Someone here may not be who they say they are."
        )}
      </p>
      {error && (
        <p role="alert" className="community-error">
          {error}
        </p>
      )}
      <Button type="primary" htmlType="submit" loading={busy}>
        {me.name ? t("community.join.agreeButton", "Agree and go on") : t("community.join.button", "Join")}
      </Button>
    </form>
  );
}

JoinForm.propTypes = {
  me: PropTypes.shape({
    name: PropTypes.string,
    rules: PropTypes.array.isRequired,
    rules_version: PropTypes.string.isRequired,
  }).isRequired,
  onJoined: PropTypes.func.isRequired,
};
