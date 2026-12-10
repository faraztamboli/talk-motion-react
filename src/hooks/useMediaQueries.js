import React from "react";
import usePhone from "./usePhone";

const readWidth = () => (typeof window === "undefined" ? 1024 : window.innerWidth);

/**
 * Layout sizes for the app shell.
 * - `phone`: the phone layout (see usePhone): no sidebar at all (widths 0), a bottom tab bar instead.
 * - otherwise a 200 px sidebar that folds to a 60 px icon strip.
 * - `sm` (<= 576 px) and `md` (<= 768 px) are kept for pages that tighten their padding.
 */
function useMediaQueries() {
  const phone = usePhone();
  const [width, setWidth] = React.useState(readWidth);
  const [folded, setFolded] = React.useState(false);

  React.useEffect(() => {
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setWidth(readWidth()));
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const onCollapsed = React.useCallback(() => setFolded((f) => !f), []);

  return {
    phone,
    collapsed: phone ? true : folded,
    collapsedWidth: phone ? 0 : 60,
    sideBarWidth: phone ? 0 : 200,
    onCollapsed,
    sm: width <= 576,
    md: width <= 768,
  };
}

export default useMediaQueries;
