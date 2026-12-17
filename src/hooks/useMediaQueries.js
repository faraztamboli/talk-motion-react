import React from "react";
import usePhone from "./usePhone";

const readWidth = () => (typeof window === "undefined" ? 1024 : window.innerWidth);

/** The root font size in px (16 unless the Text size setting or the browser changed it). */
const readRootPx = () => {
  const root = globalThis.document?.documentElement;
  if (!root || typeof getComputedStyle !== "function") return 16;
  const px = parseFloat(getComputedStyle(root).fontSize);
  return Number.isFinite(px) && px > 0 ? px : 16;
};

/**
 * The open sidebar's width: 200 px at the default 16 px text, wider with larger text so its
 * names are not broken mid-word (T-1 check: "conversations" at 24 px did not fit 200 px), and
 * never more than 320 px.
 */
export function sidebarWidth(rootPx) {
  return Math.min(320, Math.max(200, Math.round((200 * rootPx) / 16)));
}

/**
 * Layout sizes for the app shell.
 * - `phone`: the phone layout (see usePhone): no sidebar at all (widths 0), a bottom tab bar instead.
 * - otherwise a sidebar 200 px wide (wider with larger text, `sidebarWidth`) that folds to a
 *   60 px icon strip.
 * - `sm` (<= 576 px) and `md` (<= 768 px) are kept for pages that tighten their padding.
 */
function useMediaQueries() {
  const phone = usePhone();
  const [width, setWidth] = React.useState(readWidth);
  const [folded, setFolded] = React.useState(false);
  const [rootPx, setRootPx] = React.useState(readRootPx);

  React.useEffect(() => {
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setWidth(readWidth());
        setRootPx(readRootPx());
      });
    };
    window.addEventListener("resize", onResize);
    // The Text size setting changes the root font size through an attribute on <html>.
    const root = globalThis.document?.documentElement;
    const watch = root && typeof MutationObserver === "function" ? new MutationObserver(() => setRootPx(readRootPx())) : null;
    watch?.observe(root, { attributes: true, attributeFilter: ["data-text-scale"] });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      watch?.disconnect();
    };
  }, []);

  const onCollapsed = React.useCallback(() => setFolded((f) => !f), []);

  return {
    phone,
    collapsed: phone ? true : folded,
    collapsedWidth: phone ? 0 : 60,
    sideBarWidth: phone ? 0 : sidebarWidth(rootPx),
    onCollapsed,
    sm: width <= 576,
    md: width <= 768,
  };
}

export default useMediaQueries;
