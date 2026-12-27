import React from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";

/** Why nobody can write now. It names no day: nobody has set one. */
export default function Closed({ why }) {
  const { t } = useTranslation();
  if (!why) return null;
  return (
    <p className="community-note" role="note">
      {why === "rules"
        ? t("community.closed.rules", "The community is not open yet: its rules are not agreed. Nobody can write here now.")
        : t("community.closed.moderators", "Nobody can write here now, because there are not enough moderators to read reports.")}
    </p>
  );
}

Closed.propTypes = { why: PropTypes.oneOf(["rules", "moderators"]) };
