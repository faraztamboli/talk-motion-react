import React from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AccessibilityIcon } from "../launcher/icons";
import "../launcher/launcher.css";

/**
 * Accessibility settings from the header of every page (Deaf-first WP3, flag `preferences`): one
 * press from anywhere in the app. On a computer: the figure and the word; on a phone: the figure
 * alone in a 44 px target, still named for screen readers.
 */
export default function AccessibilityButton({ compact = false }) {
  const { t } = useTranslation();
  const label = t("a11y.open", "Accessibility settings");
  return (
    <Link
      to="/me/accessibility"
      className={`ant-btn ant-btn-default tm-launcher-btn tm-a11y-btn${compact ? " tm-launcher-btn--compact" : ""}`}
      aria-label={compact ? label : undefined}
      title={label}
    >
      <AccessibilityIcon />
      {compact ? null : <span className="tm-launcher-btn__label">{t("a11y.button", "Accessibility")}</span>}
    </Link>
  );
}

AccessibilityButton.propTypes = {
  compact: PropTypes.bool,
};
