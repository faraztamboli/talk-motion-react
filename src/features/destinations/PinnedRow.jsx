import React from "react";
import { Link } from "react-router-dom";
import useNavFlags from "../registry/useNavFlags";
import { featureIcon } from "../launcher/icons";
import useFavourites from "./favourites";
import "./destinations.css";

/**
 * Home's first row with the `destinations` flag: what the person pinned, one tap each. Shows
 * nothing until something is pinned (no invented suggestions), and only pins this person can
 * open (TM-INV-014). "Change what is pinned" goes to Me.
 */
export default function PinnedRow() {
  const flags = useNavFlags();
  const { features } = useFavourites(flags);
  if (!flags.destinations || features.length === 0) return null;
  return (
    <section className="tm-pinned" aria-labelledby="tm-pinned-heading">
      <h2 id="tm-pinned-heading" className="tm-pinned__heading">Pinned</h2>
      <ul className="tm-pinned__list">
        {features.map((feature) => (
          <li key={feature.id}>
            <Link to={feature.route} className="tm-pinned__link">
              <span className="tm-pinned__icon" aria-hidden="true">{featureIcon(feature.icon)}</span>
              <span>{feature.name}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/me" className="tm-pinned__edit">Change what is pinned</Link>
    </section>
  );
}
