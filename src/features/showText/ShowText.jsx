import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Input } from "antd";
import {
  ArrowLeftOutlined,
  BgColorsOutlined,
  ControlOutlined,
  EditOutlined,
  ExpandOutlined,
  MinusOutlined,
  PlusOutlined,
  RetweetOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { MAX_SIZE, MIN_SIZE, SHOW_TEXT_MAX_LENGTH, largestFit, stepSize } from "./fit";
import { readShowPrefs, saveShowPrefs } from "./showPrefs";
import "./showText.css";

// A phone, upright or on its side: the words need the room, so the buttons for size, colours and
// direction wait behind one button ("Options").
const SMALL_SCREEN = "(max-width: 899px), (max-height: 500px)";
const isSmallScreen = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && Boolean(window.matchMedia(SMALL_SCREEN).matches);

// Pressing a button must not take the focus out of the box first: on a phone that closes the
// keyboard and brings the tab bar back, the page moves under the finger and the press is lost.
const keepFocus = (event) => event.preventDefault();

/**
 * Show text (Deaf-first WP8, TM-COMM-007): the person's words, as large as the screen allows, to
 * hold up to the person in front of them. It covers the whole screen.
 *
 * It only shows. Nothing here sends the words anywhere, stores them or speaks them: there is no
 * call to the server, to storage (the colours are remembered, never the words) or to a voice.
 * The words belong to whoever opened it (`text`, `onTextChange`), so closing it loses nothing.
 *
 * Two states: writing (a box and "Show it large") and showing. It opens showing when there are
 * words already, writing when there are none.
 */
export default function ShowText({
  text,
  onTextChange,
  onClose,
  closeLabel = null,
  closeMore = null,
  notice = null,
  // The words are somebody's finished text (a Communication Pass): shown, not rewritten here.
  fixed = false,
  // What the dialog is called when it is not the Show text page's own words.
  label = null,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [writing, setWriting] = useState(() => !fixed && !String(text || "").trim());
  const [swapped, setSwapped] = useState(() => readShowPrefs().swapped);
  const [turned, setTurned] = useState(false);
  // The size chosen with Bigger or Smaller, in px; null = as large as fits the screen.
  const [manual, setManual] = useState(null);
  const [size, setSize] = useState(MIN_SIZE);
  const [small, setSmall] = useState(isSmallScreen);
  const [options, setOptions] = useState(false);
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const wordsRef = useRef(null);
  const inputRef = useRef(null);
  const closeRef = useRef(null);

  // ---- as large as fits: measured in the page, again whenever the words or the screen change
  const fit = useCallback(() => {
    const stage = stageRef.current;
    const words = wordsRef.current;
    if (!stage || !words) return;
    const apply = (px) => words.style.setProperty("--show-size", `${px}px`);
    let px = manual;
    if (px == null) {
      const style = getComputedStyle(stage);
      const room = stage.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
      px = largestFit((candidate) => {
        apply(candidate);
        // While measuring, a long word is not broken: the size goes down until the word fits.
        words.style.overflowWrap = "normal";
        const high = words.offsetHeight;
        const tooWide = words.scrollWidth > words.clientWidth;
        words.style.overflowWrap = "";
        // With the page's own wrapping a word that is a fraction of a pixel too wide would be
        // broken in two; the height shows that, and it is not a fit.
        return !tooWide && high <= room && words.offsetHeight === high;
      });
    }
    apply(px);
    setSize(px);
  }, [manual]);

  useLayoutEffect(() => {
    if (!writing) fit();
  }, [writing, text, fit]);

  useEffect(() => {
    if (writing) return undefined;
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    const watcher = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    if (watcher && stageRef.current) watcher.observe(stageRef.current);
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
      watcher?.disconnect();
    };
  }, [writing, fit]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(SMALL_SCREEN);
    const onChange = () => setSmall(Boolean(query.matches));
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);

  // ---- the screen stays on while the words are shown, where the browser can do that
  useEffect(() => {
    if (writing) return undefined;
    let lock = null;
    let gone = false;
    const keepOn = async () => {
      try {
        const got = await navigator.wakeLock?.request?.("screen");
        if (gone) got?.release?.();
        else lock = got || null;
      } catch {
        // not allowed or not supported: the device's own screen timeout applies
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") keepOn();
    };
    keepOn();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", onVisible);
      try {
        lock?.release?.();
      } catch {
        // already released
      }
    };
  }, [writing]);

  // ---- a dialog over the page: focus comes in, stays in, and goes back where it was
  useEffect(() => {
    const before = document.activeElement;
    document.body.classList.add("tm-show-open");
    return () => {
      document.body.classList.remove("tm-show-open");
      if (before && typeof before.focus === "function" && document.contains(before)) before.focus();
    };
  }, []);

  useEffect(() => {
    if (writing) inputRef.current?.focus();
    else closeRef.current?.focus();
  }, [writing]);

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const stops = [...(rootRef.current?.querySelectorAll("button:not([disabled]), textarea, [tabindex='0']") || [])];
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const swap = () => {
    setSwapped((was) => {
      saveShowPrefs({ swapped: !was });
      return !was;
    });
  };

  const hasWords = Boolean(String(text || "").trim());
  const show = () => {
    if (hasWords) setWriting(false);
  };

  return (
    <div
      className={`tm-show${swapped ? " tm-show--swapped" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={label || t("showText.title", "Show text")}
      ref={rootRef}
      onKeyDown={onKeyDown}
    >
      <div className="tm-show__bar">
        <Button size="large" ref={closeRef} icon={<ArrowLeftOutlined aria-hidden />} onClick={onClose}>
          {closeLabel || t("showText.close", "Close")}
          {closeMore && <span className="tm-visually-hidden"> {closeMore}</span>}
        </Button>
        {!writing && !fixed && (
          <Button size="large" icon={<EditOutlined aria-hidden />} onClick={() => setWriting(true)}>
            {t("showText.change", "Change the words")}
          </Button>
        )}
        {!writing && small && (
          <Button
            size="large"
            icon={<ControlOutlined aria-hidden />}
            aria-expanded={options}
            onClick={() => setOptions((was) => !was)}
          >
            {t("showText.options", "Options")}
          </Button>
        )}
        {!writing && (!small || options) && (
          <>
            {/* At the smallest or the largest size the button stays where the focus is and says
                it is unavailable: a button that goes away under the focus drops the focus on the
                page behind (R43-W3). */}
            <Button
              size="large"
              icon={<MinusOutlined aria-hidden />}
              aria-disabled={size <= MIN_SIZE}
              className={size <= MIN_SIZE ? "tm-show__edge" : undefined}
              onClick={() => (size <= MIN_SIZE ? null : setManual(stepSize(size, -1)))}
            >
              {t("showText.smaller", "Smaller")}
            </Button>
            <Button
              size="large"
              icon={<PlusOutlined aria-hidden />}
              aria-disabled={size >= MAX_SIZE}
              className={size >= MAX_SIZE ? "tm-show__edge" : undefined}
              onClick={() => (size >= MAX_SIZE ? null : setManual(stepSize(size, 1)))}
            >
              {t("showText.bigger", "Bigger")}
            </Button>
            {manual != null && (
              <Button size="large" icon={<ExpandOutlined aria-hidden />} onClick={() => setManual(null)}>
                {t("showText.fit", "Fit the screen")}
              </Button>
            )}
            <Button size="large" icon={<BgColorsOutlined aria-hidden />} aria-pressed={swapped} onClick={swap}>
              {t("showText.swap", "Swap colours")}
            </Button>
            <Button
              size="large"
              icon={<RetweetOutlined aria-hidden />}
              aria-pressed={turned}
              onClick={() => setTurned((was) => !was)}
            >
              {t("showText.turn", "Turn it round")}
            </Button>
          </>
        )}
      </div>

      {notice && (
        <p className="tm-show__notice" role="status">
          {notice}
        </p>
      )}

      {writing ? (
        <div className="tm-show__write">
          <label className="tm-show__label" htmlFor={id}>
            {t("showText.label", "What do you want to show?")}
          </label>
          <Input.TextArea
            id={id}
            ref={inputRef}
            className="tm-show__input"
            value={text}
            maxLength={SHOW_TEXT_MAX_LENGTH}
            autoSize={{ minRows: 3, maxRows: 8 }}
            onChange={(event) => onTextChange(event.target.value)}
            onKeyDown={(event) => {
              // Enter is a new line here; Ctrl or Cmd with Enter shows the words.
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                show();
              }
            }}
          />
          <p className="tm-show__promise">
            {t("showText.promise", "Shown on this screen only. Nothing is sent, saved or spoken.")}
          </p>
          <Button type="primary" size="large" disabled={!hasWords} onMouseDown={keepFocus} onClick={show}>
            {t("showText.show", "Show it large")}
          </Button>
        </div>
      ) : (
        <div
          className={`tm-show__stage${turned ? " tm-show__stage--turned" : ""}`}
          ref={stageRef}
          // it scrolls when the words are larger than the screen, so the keyboard must reach it
          tabIndex={0}
          role="group"
          aria-label={t("showText.words", "The words you are showing")}
        >
          <p className="tm-show__words" ref={wordsRef}>
            {text}
          </p>
        </div>
      )}
    </div>
  );
}
