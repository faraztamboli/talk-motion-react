import React from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { day } from "./words";

/** That a person cannot write now, until when, and which rule it was about. */
export default function Suspended({ suspended, rules }) {
  const { t } = useTranslation();
  return (
    <div className="community-note" role="note">
      <p>
        <strong>
          {suspended.until
            ? t("community.suspended.until", { defaultValue: "You cannot write here until {{day}}.", day: day(suspended.until) })
            : t("community.suspended.open", "You cannot write here until a moderator ends this.")}
        </strong>
      </p>
      <p>
        {t("community.suspended.rule", { defaultValue: "A moderator decided this. It is about this rule: {{rule}}", rule: rules.find((r) => r.key === suspended.rule)?.text || suspended.rule })}
      </p>
      <p>{t("community.suspended.still", "You can still read, report and block, and delete what you wrote.")}</p>
    </div>
  );
}

Suspended.propTypes = {
  suspended: PropTypes.shape({ until: PropTypes.string, rule: PropTypes.string.isRequired }).isRequired,
  rules: PropTypes.arrayOf(PropTypes.shape({ key: PropTypes.string, text: PropTypes.string })).isRequired,
};
