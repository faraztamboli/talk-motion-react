import React from "react";
import PropTypes from "prop-types";
import { Button, Popover } from "antd";
import { useTranslation } from "react-i18next";
import "./signInput.css";

const SHOWN_SIGNS = 12;

/** "Signs it knows: …", with every sign one tap away when the list is long. */
export default function KnownSigns({ signs }) {
  const { t } = useTranslation();
  if (signs.length <= SHOWN_SIGNS) {
    return <p className="tm-tr-hint">{t("translator.knownSigns", "Signs it knows: {{signs}}", { signs: signs.join(", ") })}</p>;
  }
  const all = (
    <ul className="tm-tr-allsigns" aria-label={t("translator.allSigns", "Every sign it knows")}>
      {[...signs].sort((a, b) => a.localeCompare(b)).map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
  );
  return (
    <p className="tm-tr-hint">
      {t("translator.knownSignsMany", "It knows {{count}} signs, such as {{signs}}.", {
        count: signs.length,
        signs: signs.slice(0, SHOWN_SIGNS).join(", "),
      })}{" "}
      <Popover content={all} title={t("translator.allSigns", "Every sign it knows")} trigger="click">
        <Button type="link" size="small" className="tm-tr-linkbtn">
          {t("translator.seeAllSigns", "See all")}
        </Button>
      </Popover>
    </p>
  );
}

KnownSigns.propTypes = { signs: PropTypes.arrayOf(PropTypes.string).isRequired };

/** What it can and cannot do, in plain words (flag sign_screen; claims register, TM-INV-018). */
export function SignLimits() {
  const { t } = useTranslation();
  return (
    <p className="tm-si-limits">
      {t("signInput.limits", "It recognises some single signs, not whole sentences, and it is often wrong. Check each word before you use it.")}
    </p>
  );
}
