import { useEffect, useState } from "react";

/**
 * Which phone layout the conversation uses (W-4: the newest caption readable while typing).
 *   "landscape"  a phone on its side: captions on the left, the typing box at the bottom right
 *   "portrait"   any other small or short screen: the typing box right under the captions
 *   null         wider screens: the layout reviewed before, unchanged
 * The same media queries as conversation.css, so the order of things in the page (and so the
 * order a keyboard or screen reader goes through them) always matches what is on the screen.
 */
export const COMPACT_QUERY = "(max-width: 767px), (max-height: 500px)";
export const LANDSCAPE_QUERY = "(max-height: 500px) and (min-width: 560px) and (orientation: landscape)";

function matches(query) {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
}

export function compactLayoutNow() {
  if (matches(LANDSCAPE_QUERY)) return "landscape";
  if (matches(COMPACT_QUERY)) return "portrait";
  return null;
}

export default function useCompactLayout() {
  const [layout, setLayout] = useState(compactLayoutNow);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const queries = [window.matchMedia(COMPACT_QUERY), window.matchMedia(LANDSCAPE_QUERY)];
    const changed = () => setLayout(compactLayoutNow());
    queries.forEach((q) => q.addEventListener?.("change", changed));
    changed();
    return () => queries.forEach((q) => q.removeEventListener?.("change", changed));
  }, []);
  return layout;
}
