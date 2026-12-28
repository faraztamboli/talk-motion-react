import React, { useState } from "react";
import PropTypes from "prop-types";
import { Button, Input } from "antd";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { join, leave, unblockPerson } from "./api";
import { REASONS, day } from "./words";

const WHY = Object.fromEntries(REASONS);

/** The person's name here, who they blocked, what became of their reports, and leaving. */
export default function AboutMe({ me, act, focusAfter }) {
  const { t } = useTranslation();
  const [name, setName] = useState(me.name);
  const outcomes = {
    kept: t("community.outcome.kept", "A moderator looked and decided that it can stay."),
    hidden: t("community.outcome.hidden", "A moderator hid it."),
    suspended: t("community.outcome.suspended", "A moderator stopped this person from writing."),
  };
  const kinds = {
    post: t("community.kind.post", "A post"),
    answer: t("community.kind.answer", "An answer"),
    person: t("community.kind.person", "A person"),
  };
  const unblock = t("community.me.unblock", "Unblock");
  const leaveText = t("community.me.leave", "Leave the community");
  return (
    <details className="community-box">
      <summary>{t("community.me.title", "You and this community")}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          act(() => join(name.trim(), me.rules_version), t("community.me.named", "Your name here is changed."));
        }}
      >
        <label className="community-field">
          {t("community.join.name", "Your name here")}
          <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <Button htmlType="submit" disabled={!name.trim() || name.trim() === me.name}>
          {t("community.me.rename", "Change the name")}
        </Button>
      </form>

      <h3>{t("community.me.blocked", "People you blocked")}</h3>
      {me.blocked.length === 0 && <p>{t("community.me.nobody", "Nobody.")}</p>}
      <ul className="community-plainlist">
        {me.blocked.map((p) => (
          <li key={p.id} className="community-row">
            <span>{p.name}</span>
            <Button
              aria-label={`${unblock}: ${p.name}`}
              onClick={() => act(() => unblockPerson(p.id), t("community.me.unblocked", { defaultValue: "You see {{name}} again.", name: p.name }))}
            >
              {unblock}
            </Button>
          </li>
        ))}
      </ul>

      <h3>{t("community.me.reports", "Your reports")}</h3>
      {me.reports.length === 0 && <p>{t("community.me.noReports", "You have not reported anything.")}</p>}
      <ul className="community-plainlist">
        {me.reports.map((r) => (
          <li key={`${r.at}${r.about}${r.reason}`} className="community-row">
            <span>
              {kinds[r.about]}, {day(r.at)}: {t(`community.reason.${r.reason}`, WHY[r.reason] || r.reason)}.{" "}
              <strong>{r.outcome ? outcomes[r.outcome] : t("community.outcome.open", "No moderator has decided yet.")}</strong>
            </span>
          </li>
        ))}
      </ul>

      <h3>{leaveText}</h3>
      <p>{t("community.me.leaveWhat", "Everything you wrote here is deleted, and other people's answers to your posts. The people you blocked are not blocked any more. You can join again later.")}</p>
      <AccessibleConfirm
        title={t("community.me.leaveAsk", "Leave, and delete everything you wrote here?")}
        description={t("community.me.leaveSure", "It cannot be brought back.")}
        okText={leaveText}
        onConfirm={() => act(leave, t("community.me.left", "You have left the community, and what you wrote is deleted."))}
        focusAfter={focusAfter}
      >
        <Button danger>{leaveText}</Button>
      </AccessibleConfirm>
    </details>
  );
}

AboutMe.propTypes = {
  me: PropTypes.shape({
    name: PropTypes.string.isRequired,
    rules_version: PropTypes.string.isRequired,
    blocked: PropTypes.array.isRequired,
    reports: PropTypes.array.isRequired,
  }).isRequired,
  act: PropTypes.func.isRequired,
  focusAfter: PropTypes.func.isRequired,
};
