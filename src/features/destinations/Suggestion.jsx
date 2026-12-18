import React, { useEffect, useId, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { Button } from "antd";
import { BulbOutlined, CloseOutlined } from "@ant-design/icons";
import useNavFlags from "../registry/useNavFlags";
import { suggestionFor } from "../registry/suggestions";
import usePreferences from "../preferences/store";
import { MAX_DISMISSED } from "../preferences/prefs";
import "./destinations.css";

/**
 * One suggestion at a natural moment (WP4-R4, TM-DISC-006), from registry/suggestions.js. The
 * screen renders it only right after the moment (a conversation ended, a practice finished).
 *
 * "Don't show again" stores the id in onboarding.dismissed, so it never comes back, on any device.
 * The tip is then replaced by one focused line saying so, so keyboard and screen-reader users are
 * not dropped on the page. With the `destinations` flag off it renders nothing.
 */
export default function Suggestion({ id }) {
  const flags = useNavFlags();
  const [prefs, setPref] = usePreferences();
  const headingId = `tm-suggestion-${useId().replace(/:/g, "")}`;
  const [justDismissed, setJustDismissed] = useState(false);
  const doneRef = useRef(null);
  const dismissed = prefs?.onboarding?.dismissed || [];
  const suggestion = suggestionFor(id, { flags, dismissed });

  useEffect(() => {
    if (justDismissed) doneRef.current?.focus();
  }, [justDismissed]);

  if (!flags.destinations) return null;
  if (justDismissed) {
    return (
      <p className="tm-suggestion__done" ref={doneRef} tabIndex={-1} role="status">
        Hidden. This tip will not be shown again.
      </p>
    );
  }
  if (!suggestion) return null;

  const dismiss = () => {
    setPref("onboarding.dismissed", [...dismissed, id].slice(-MAX_DISMISSED));
    setJustDismissed(true);
  };

  return (
    <aside className="tm-suggestion" aria-labelledby={headingId}>
      <span className="tm-suggestion__icon" aria-hidden="true">
        <BulbOutlined />
      </span>
      <div className="tm-suggestion__body">
        {/* Not a heading: a tip is not a section of the page, and page heading levels vary. */}
        <p id={headingId} className="tm-suggestion__title">
          {suggestion.title}
        </p>
        <p className="tm-suggestion__text">{suggestion.text}</p>
        <Link to={suggestion.to} className="tm-suggestion__link">
          {suggestion.link}
        </Link>
      </div>
      <Button
        type="text"
        className="tm-suggestion__dismiss"
        icon={<CloseOutlined />}
        onClick={dismiss}
        aria-label={`Don't show again: ${suggestion.title}`}
      >
        Don&apos;t show again
      </Button>
    </aside>
  );
}

Suggestion.propTypes = {
  id: PropTypes.string.isRequired,
};
