import React, { useMemo } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { availableFeatures, destinationById } from "../registry/features";
import useNavFlags from "../registry/useNavFlags";
import { featureIcon } from "../launcher/icons";
import MetaDecorator from "../../components/MetaDecorator";
import LanguageSelector from "../../components/ui/LanguageSelector";
import ThemeSwitch from "../../theme/ThemeSwitch";
import useFavourites from "./favourites";
import "./destinations.css";

/**
 * A destination's own page (Deaf-first WP4): everything in Communicate, Learn, Community or Me
 * that this person can open, from the feature registry, in plain words. Settings and help that
 * live inside a feature are listed too, with where to find them. Each item can be pinned to Home.
 * Me also holds the pinned list itself (move up, move down, unpin, reset), the language and
 * the theme: on a phone it takes the place of the old More sheet.
 */
export function PinButton({ feature, favourites }) {
  const on = favourites.isPinned(feature.id);
  const disabled = !on && favourites.full;
  return (
    <button
      type="button"
      className="tm-hub__pin"
      aria-pressed={on}
      aria-label={`${on ? "Pinned" : "Pin to Home"}: ${feature.name}`}
      disabled={disabled}
      onClick={() => favourites.toggle(feature.id)}
    >
      {on ? "Pinned" : "Pin to Home"}
    </button>
  );
}

PinButton.propTypes = {
  feature: PropTypes.object.isRequired,
  favourites: PropTypes.object.isRequired,
};

export function PinnedManager({ favourites }) {
  const list = favourites.features;
  if (list.length === 0) {
    return <p className="tm-hub__empty">Nothing pinned yet. Use &quot;Pin to Home&quot; on anything you use often.</p>;
  }
  return (
    <>
      <ol className="tm-hub__pinned">
        {list.map((feature, index) => (
          <li key={feature.id} className="tm-hub__pinned-row">
            <span className="tm-hub__pinned-name">{feature.name}</span>
            <span className="tm-hub__pinned-actions">
              <button
                type="button"
                aria-label={`Move up: ${feature.name}`}
                disabled={index === 0}
                onClick={() => favourites.move(feature.id, -1)}
              >
                Move up
              </button>
              <button
                type="button"
                aria-label={`Move down: ${feature.name}`}
                disabled={index === list.length - 1}
                onClick={() => favourites.move(feature.id, 1)}
              >
                Move down
              </button>
              <button type="button" aria-label={`Unpin: ${feature.name}`} onClick={() => favourites.toggle(feature.id)}>
                Unpin
              </button>
            </span>
          </li>
        ))}
      </ol>
      <button type="button" className="tm-hub__reset" onClick={favourites.reset}>
        Unpin everything
      </button>
    </>
  );
}

PinnedManager.propTypes = {
  favourites: PropTypes.object.isRequired,
};

export default function HubPage({ destination }) {
  const flags = useNavFlags();
  const favourites = useFavourites(flags);
  const place = destinationById(destination);
  const features = useMemo(
    () => availableFeatures(flags).filter((f) => f.destination === destination),
    [flags, destination]
  );
  if (!place) return null;

  return (
    <>
      <MetaDecorator title={`${place.name} - TalkMotion`} description={place.description} />
      <div className="layout-bg mh-100vh tm-hub">
        <h1 className="tm-hub__title">{place.name}</h1>
        <p className="tm-hub__intro">{place.description}</p>

        {destination === "me" && (
          <section className="tm-hub__section" aria-labelledby="tm-hub-pinned">
            <h2 id="tm-hub-pinned" className="tm-hub__heading">Pinned to Home</h2>
            <PinnedManager favourites={favourites} />
          </section>
        )}

        <section className="tm-hub__section" aria-labelledby="tm-hub-all">
          <h2 id="tm-hub-all" className="tm-hub__heading">
            {destination === "me" ? "Your account and places" : `Everything in ${place.name}`}
          </h2>
          <ul className="tm-hub__list">
            {features.map((feature) => (
              <li key={feature.id} className="tm-hub__item">
                <Link to={feature.route} className="tm-hub__link">
                  <span className="tm-hub__icon" aria-hidden="true">{featureIcon(feature.icon)}</span>
                  <span className="tm-hub__text">
                    <span className="tm-hub__name">{feature.name}</span>
                    <span className="tm-hub__desc">{feature.description}</span>
                    {feature.hint && <span className="tm-hub__hint">{feature.hint}</span>}
                  </span>
                </Link>
                <PinButton feature={feature} favourites={favourites} />
              </li>
            ))}
          </ul>
        </section>

        {destination === "me" && (
          <section className="tm-hub__section" aria-labelledby="tm-hub-settings">
            <h2 id="tm-hub-settings" className="tm-hub__heading">Language and look</h2>
            <div className="tm-hub__setting">
              <span>Language</span>
              <LanguageSelector size="large" />
            </div>
            <ThemeSwitch className="tm-hub__theme" />
          </section>
        )}
      </div>
    </>
  );
}

HubPage.propTypes = {
  destination: PropTypes.oneOf(["communicate", "learn", "community", "me"]).isRequired,
};
