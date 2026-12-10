import { useEffect, useState } from "react";

/**
 * When the app uses its phone layout: a bottom tab bar instead of the sidebar, one thing at a
 * time on busy pages. Phones held upright are under 768 px wide; a phone turned sideways is
 * wider but short, so a touch screen under 500 px tall counts too.
 */
export const PHONE_QUERY = "(max-width: 767px), (pointer: coarse) and (max-height: 500px)";

export function isPhone() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;
}

/** True while the phone layout applies; follows rotation and window resizing. */
export default function usePhone() {
  const [phone, setPhone] = useState(isPhone);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const mq = window.matchMedia(PHONE_QUERY);
    const update = () => setPhone(mq.matches);
    update();
    if (mq.addEventListener) mq.addEventListener("change", update);
    else mq.addListener(update); // Safari before 14
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", update);
      else mq.removeListener(update);
    };
  }, []);
  return phone;
}
