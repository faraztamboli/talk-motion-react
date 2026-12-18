import React, { useId } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import useNavFlags from "../registry/useNavFlags";
import { relatedActions } from "../registry/related";
import { featureIcon } from "../launcher/icons";
import "./destinations.css";

/**
 * "Related" links inside a screen (WP4-R3, TM-NAV-003), from registry/related.js: only what this
 * person can open. With the `destinations` flag off it renders nothing, so screens are unchanged.
 */
export default function RelatedActions({ screen }) {
  const flags = useNavFlags();
  const headingId = `tm-related-${useId().replace(/:/g, "")}`;
  const actions = relatedActions(screen, flags);
  if (!flags.destinations || actions.length === 0) return null;
  return (
    <nav className="tm-pinned tm-related" aria-labelledby={headingId}>
      <h2 id={headingId} className="tm-pinned__heading">
        Related
      </h2>
      <ul className="tm-pinned__list">
        {actions.map((action) => (
          <li key={action.key}>
            <Link to={action.to} className="tm-pinned__link">
              <span className="tm-pinned__icon" aria-hidden="true">
                {featureIcon(action.icon)}
              </span>
              <span>{action.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

RelatedActions.propTypes = {
  screen: PropTypes.oneOf(["video", "conversation-start", "course", "learn"]).isRequired,
};
