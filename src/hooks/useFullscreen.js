import { useCallback, useEffect, useState } from "react";

const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

/**
 * Full screen for a player (the element in `ref`). Uses the browser's real full screen where it
 * can. iPhone Safari only allows that for a bare <video>, which would drop the signer and the
 * captions laid over it, so there (and whenever the browser refuses) the element fills the
 * window instead: `fallback` is then true and the element needs the class `tm-fill-screen`
 * (components/Layout/mobile.css) and a way out of its own, because the page's controls are
 * covered. Esc leaves either kind.
 */
export default function useFullscreen(ref) {
  const [native, setNative] = useState(false);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const onChange = () => setNative(Boolean(ref.current) && fullscreenElement() === ref.current);
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, [ref]);

  // Filling the window: the page behind must not scroll, and the tab bar steps aside.
  useEffect(() => {
    if (!fallback) return undefined;
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    document.body.classList.add("tm-filling-screen");
    const onKey = (event) => {
      if (event.key === "Escape") setFallback(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      html.style.overflow = before;
      document.body.classList.remove("tm-filling-screen");
      window.removeEventListener("keydown", onKey);
    };
  }, [fallback]);

  const toggle = useCallback(async () => {
    if (fallback) {
      setFallback(false);
      return;
    }
    if (fullscreenElement()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      try {
        await exit?.call(document);
      } catch {
        // already left
      }
      return;
    }
    const el = ref.current;
    if (!el) return;
    const request = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!request) {
      setFallback(true);
      return;
    }
    try {
      await request.call(el);
    } catch {
      setFallback(true);
    }
  }, [fallback, ref]);

  return { active: native || fallback, fallback, toggle, supported: true };
}
