import React from "react";
import PropTypes from "prop-types";
import { Alert, Button, Popover, Select } from "antd";
import { useTranslation } from "react-i18next";
import { SIGN_SETS, isExperimentalSet } from "./signSets";
import "./signSet.css";

/**
 * Which signs the avatar uses. The experimental sets say plainly that no Deaf signer has checked
 * them, and credit their sources (PopSign's CC BY licence requires it).
 */
export default function SignSetPicker({ value, onChange, compact = false }) {
  const { t } = useTranslation();
  const names = {
    talkmotion: t("avatar.signSet.talkmotion", "TalkMotion signs"),
    "motion-capture": t("avatar.signSet.motionCapture", "Motion capture (experimental)"),
    phone: t("avatar.signSet.phone", "Phone recordings (experimental)"),
  };
  const credit = {
    "motion-capture": t(
      "avatar.signSet.motionCaptureCredit",
      "Motion capture: Sign Language Mocap Archive by Studio Galt, released free of rights (CC0)."
    ),
    phone: t(
      "avatar.signSet.phoneCredit",
      "Phone recordings: PopSign ASL v1.0 by Georgia Tech and the Deaf Professional Arts Network, used under CC BY 4.0."
    ),
  };
  return (
    <div className={`tm-sign-set ${compact ? "is-compact" : ""}`}>
      <label className="tm-sign-set-row">
        <span className="tm-sign-set-label">{t("avatar.signSet.label", "Signs")}</span>
        <Select
          size="small"
          value={value}
          onChange={onChange}
          options={SIGN_SETS.map((s) => ({ value: s.id, label: names[s.id] }))}
          aria-label={t("avatar.signSet.aria", "Which signs the avatar uses")}
          popupMatchSelectWidth={false}
        />
        <Popover
          trigger="click"
          title={t("avatar.signSet.creditsTitle", "Where the avatar's signs come from")}
          content={
            <ul className="tm-sign-set-credits">
              <li>{t("avatar.signSet.creditTm", "TalkMotion's own signers.")}</li>
              <li>{credit["motion-capture"]}</li>
              <li>{credit.phone}</li>
            </ul>
          }
        >
          <Button type="link" size="small" className="tm-sign-set-credits-link">
            {t("avatar.signSet.credits", "Sign credits")}
          </Button>
        </Popover>
      </label>
      {isExperimentalSet(value) && (
        <Alert
          type="warning"
          showIcon
          className="tm-sign-set-note"
          message={t("avatar.signSet.experimental", "Experimental signs: not yet checked by a Deaf signer.")}
          description={
            <>
              {t("avatar.signSet.fallback", "Words this set doesn't have are signed with TalkMotion signs.")} {credit[value]}
            </>
          }
        />
      )}
    </div>
  );
}

SignSetPicker.propTypes = {
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  compact: PropTypes.bool,
};
