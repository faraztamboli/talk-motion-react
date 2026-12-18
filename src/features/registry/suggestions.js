import { featureById, isAvailable } from "./features";

/**
 * Suggestions at natural moments (WP4-R4, TM-DISC-006): one short tip, right after the person did
 * something it follows from, pointing at a feature they can open. Dismissed once, never shown
 * again (the id goes into the preferences document's onboarding.dismissed, on every device).
 *
 * Rules: only after the moment named in `moment`, never on arrival; a registry feature the person
 * can open (TM-INV-014); no claim beyond what the feature does.
 */
export const SUGGESTIONS = {
  "save-phrases": {
    moment: "A conversation has just ended (not for guests).",
    feature: "saved-phrases",
    title: "Save the phrases you say often",
    text: "Next time, tap one instead of typing it.",
    link: "Open my saved phrases",
  },
  "watch-signed-videos": {
    moment: "A Learn practice session has just finished.",
    feature: "find-videos",
    title: "See signs used in real videos",
    text: "Some videos have a person signing beside them. They are marked “Signed in the video”.",
    link: "Find videos",
  },
};

/** The suggestion to show, or null: unknown, already dismissed, or a feature this person cannot open. */
export function suggestionFor(id, { flags = {}, dismissed = [] } = {}) {
  const s = SUGGESTIONS[id];
  if (!s || dismissed.includes(id)) return null;
  const feature = featureById(s.feature);
  if (!feature || !isAvailable(feature, flags)) return null;
  return { id, title: s.title, text: s.text, link: s.link, to: feature.route };
}
