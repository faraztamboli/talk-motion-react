import React from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { Button } from "antd";
import useNavFlags from "../registry/useNavFlags";
import { availableFeatures, featureById } from "../registry/features";
import { featureIcon } from "../launcher/icons";
import usePreferences from "../preferences/store";
import useFavourites from "../destinations/favourites";
import { useRecent } from "./recent";
import "../destinations/destinations.css";
import "./home.css";

/** A row of feature links, styled like the Pinned row. */
function FeatureRow({ id, title, features, children }) {
  return (
    <section className="tm-pinned tm-home-row" aria-labelledby={id}>
      <h2 id={id} className="tm-pinned__heading">
        {title}
      </h2>
      <ul className="tm-pinned__list">
        {features.map((feature) => (
          <li key={feature.id}>
            <Link to={feature.route} className="tm-pinned__link">
              <span className="tm-pinned__icon" aria-hidden="true">
                {featureIcon(feature.icon)}
              </span>
              <span>{feature.name}</span>
            </Link>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}

FeatureRow.propTypes = {
  id: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  features: PropTypes.arrayOf(PropTypes.object).isRequired,
  children: PropTypes.node,
};

FeatureRow.defaultProps = { children: null };

/**
 * Recently used features (WP5-2, TM-HOME-002, TM-DISC-005): names only, never what was said or
 * watched. Pinned ones are left out (they are already above). Nothing shows until something was
 * used, so a new account sees no invented activity (TM-HOME-003).
 */
export function RecentRow() {
  const flags = useNavFlags();
  const { features: pinned } = useFavourites(flags);
  const { features, clear } = useRecent(flags);
  const pinnedIds = new Set(pinned.map((f) => f.id));
  const shown = features.filter((f) => !pinnedIds.has(f.id)).slice(0, 4);
  if (!flags.destinations || shown.length === 0) return null;
  return (
    <FeatureRow id="tm-recent-heading" title="Used recently" features={shown}>
      <Button type="link" className="tm-pinned__edit tm-home-row__clear" onClick={clear}>
        Clear this list
      </Button>
    </FeatureRow>
  );
}

/** Rows for what the person said they want to do (WP5-3), each a few registry features. */
export const INTEREST_ROWS = [
  { interest: "learn", title: "Learning to sign", features: ["learn", "join-classroom", "classrooms", "courses", "find-videos"] },
  { interest: "create", title: "Making videos", features: ["make-video", "my-videos", "find-videos"] },
  { interest: "teach", title: "Teaching", features: ["classrooms", "courses", "make-video"] },
  { interest: "community", title: "Community", features: ["find-videos", "signs-to-record"] },
];

/**
 * One row per interest from the preferences document, in a fixed order, with only features this
 * person can open (TM-INV-014). "Talk with people" has no row: the first screen is that.
 */
export function InterestRows() {
  const flags = useNavFlags();
  const [prefs] = usePreferences();
  if (!flags.destinations) return null;
  const interests = prefs.interests || [];
  const open = new Set(availableFeatures(flags).map((f) => f.id));
  return INTEREST_ROWS.filter((row) => interests.includes(row.interest)).map((row) => {
    const features = row.features.filter((id) => open.has(id)).map((id) => featureById(id, flags));
    if (features.length === 0) return null;
    return <FeatureRow key={row.interest} id={`tm-interest-${row.interest}`} title={row.title} features={features} />;
  });
}
