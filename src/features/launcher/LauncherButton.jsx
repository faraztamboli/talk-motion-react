import React from "react";
import PropTypes from "prop-types";
import { Button } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { openLauncher } from "./Launcher";
import "./launcher.css";

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");

/**
 * Opens "What do you want to do?". On a computer: icon and the word Search, with the keyboard
 * shortcut in its tooltip. On a phone: the icon alone, still named for screen readers, in a
 * 44 px target.
 */
export default function LauncherButton({ compact = false }) {
  const { t } = useTranslation();
  const shortcut = isMac() ? "⌘K" : "Ctrl+K";
  const label = t("launcher.open", "Search: what do you want to do?");
  return (
    <Button
      className={`tm-launcher-btn${compact ? " tm-launcher-btn--compact" : ""}`}
      icon={<SearchOutlined aria-hidden="true" />}
      onClick={openLauncher}
      aria-label={compact ? label : undefined}
      aria-keyshortcuts={isMac() ? "Meta+K" : "Control+K"}
      title={`${label} (${shortcut})`}
    >
      {compact ? null : <span className="tm-launcher-btn__label">{t("launcher.button", "Search")}</span>}
    </Button>
  );
}

LauncherButton.propTypes = {
  compact: PropTypes.bool,
};
