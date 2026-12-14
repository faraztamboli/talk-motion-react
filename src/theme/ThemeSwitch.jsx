import React from "react";
import PropTypes from "prop-types";
import { Radio } from "antd";
import { useTranslation } from "react-i18next";
import { useTheme } from "./ThemeProvider";
import "./themeSwitch.css";

/**
 * Screen colours: Same as my device, Light, Dark or High contrast. Shown only while the
 * theme_choice flag is on. A real radio group, so it works with the keyboard (arrow keys) and
 * screen readers, and the choice applies at once with nothing to save.
 */
export default function ThemeSwitch({ className }) {
  const { t } = useTranslation();
  const { choice, setChoice, available } = useTheme();
  if (!available) return null;

  const options = [
    { value: "system", label: t("theme.system", "Same as my device") },
    { value: "light", label: t("theme.light", "Light") },
    { value: "dark", label: t("theme.dark", "Dark") },
    { value: "high-contrast", label: t("theme.highContrast", "High contrast") },
  ];

  return (
    <fieldset className={`tm-theme-switch${className ? ` ${className}` : ""}`}>
      <legend className="tm-theme-switch__legend">{t("theme.legend", "Screen colours")}</legend>
      <Radio.Group
        className="tm-theme-switch__options"
        value={choice}
        onChange={(e) => setChoice(e.target.value)}
        options={options}
      />
    </fieldset>
  );
}

ThemeSwitch.propTypes = {
  className: PropTypes.string,
};
