import { featureById, isAvailable } from "./features";

/**
 * Related actions inside a screen (WP4-R3, TM-NAV-003): a few things a person is likely to want
 * next from where they are, for example caption size from a video.
 *
 * Every action is a registry feature, so it is shown only when the person can open it
 * (TM-INV-014), under the same flags as the menu and search. `to` may point into the feature
 * (an Accessibility section such as #caption-size) but never outside it, and `label` may name
 * that section. Nothing here claims more than the feature does: from a video there is no
 * "Practise these signs", because matching a video's signs to lessons is not built.
 *
 * Screens: video (watching a captioned video), conversation-start (before a conversation; not the
 * live conversation, where leaving the page would end it), course (a course page), learn (Learn
 * signs at home).
 */
export const RELATED = {
  video: [
    { feature: "accessibility", to: "/me/accessibility#caption-size", label: "Caption size" },
    { feature: "accessibility", to: "/me/accessibility#signer-visible", label: "Signer window" },
    { feature: "make-video" },
    { feature: "learn" },
  ],
  "conversation-start": [
    { feature: "saved-phrases" },
    { feature: "accessibility", to: "/me/accessibility#caption-size", label: "Caption size" },
    { feature: "conversation-history" },
    { feature: "explain" },
  ],
  course: [
    { feature: "accessibility", to: "/me/accessibility#caption-size", label: "Caption size" },
    { feature: "accessibility", to: "/me/accessibility#signer-visible", label: "Signer window" },
    { feature: "find-videos" },
  ],
  learn: [
    { feature: "find-videos" },
    { feature: "join-classroom" },
    { feature: "accessibility", to: "/me/accessibility#signer-visible", label: "Signer window" },
  ],
};

/** The related actions for a screen that this person can open: { key, to, label, icon }. */
export function relatedActions(screen, flags = {}) {
  return (RELATED[screen] || [])
    .map((entry) => ({ entry, feature: featureById(entry.feature) }))
    .filter(({ feature }) => feature && isAvailable(feature, flags))
    .map(({ entry, feature }) => {
      const to = entry.to || feature.route;
      return { key: `${feature.id}:${to}`, to, label: entry.label || feature.name, icon: feature.icon };
    });
}
