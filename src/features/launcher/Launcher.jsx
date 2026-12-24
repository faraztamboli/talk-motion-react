import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Modal } from "antd";
import { notices } from "../../components/accessibility/notices";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { DESTINATIONS, availableFeatures } from "../registry/features";
import { searchFeatures } from "../registry/match";
import useNavFlags from "../registry/useNavFlags";
import { featureIcon } from "./icons";
import "./launcher.css";

/**
 * "What do you want to do?" (Deaf-first WP4): type what you need in your own words and go
 * straight to it. Opens with Ctrl+K / Cmd+K anywhere, or from the Search button in the header.
 * Results come from the feature registry, matched on this device (registry/match.js); only
 * features this person can open are listed.
 *
 * Keyboard: type, Up/Down to move, Enter to open, Esc to close. Screen readers hear the number
 * of results as they type (a polite live region) and each option's name and description.
 */

export const OPEN_EVENT = "tm:launcher-open";

/** Open the launcher from anywhere (a button, a link, a tip). */
export function openLauncher() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const SUGGESTED = ["conversation", "explain", "speaking-for-me", "translate", "find-videos", "join-classroom"];

function isShortcut(e) {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "k" || e.key === "K");
}

export default function Launcher() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const flags = useNavFlags();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // Closing normally gives focus back to where it was. Not when the result opens one setting on
  // a page: that page puts focus on the setting, and it must stay there.
  const [returnFocus, setReturnFocus] = useState(true);
  const inputRef = useRef(null);
  const listId = useId();

  useEffect(() => {
    const onKey = (e) => {
      if (!isShortcut(e)) return;
      e.preventDefault();
      setReturnFocus(true);
      setOpen(true);
    };
    const onOpen = () => {
      setReturnFocus(true);
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  const results = useMemo(() => {
    if (query.trim()) return searchFeatures(query, flags).map((r) => r.feature);
    const available = availableFeatures(flags);
    return SUGGESTED.map((id) => available.find((f) => f.id === id)).filter(Boolean);
  }, [query, flags]);

  useEffect(() => setActive(0), [query]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);

  const go = useCallback(
    (feature) => {
      if (feature.route.includes("#")) setReturnFocus(false);
      close();
      navigate(feature.route);
      // A setting or help inside a feature: say where to find it once there.
      if (feature.hint) notices.info({ content: feature.hint, duration: 8 });
    },
    [close, navigate]
  );

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Home" && results.length) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && results.length) {
      e.preventDefault();
      setActive(results.length - 1);
    } else if (e.key === "Enter" && results[active]) {
      e.preventDefault();
      go(results[active]);
    }
  };

  const optionId = (i) => `${listId}-opt-${i}`;
  const destinationName = (id) => DESTINATIONS.find((d) => d.id === id)?.name || "";
  const searching = Boolean(query.trim());
  const status = searching
    ? results.length
      ? t("launcher.count", "{{count}} results", { count: results.length }).replace("{{count}}", results.length)
      : t("launcher.none", "Nothing matches. Try other words, like captions, letter or class.")
    : "";

  return (
    <Modal
      open={open}
      onCancel={close}
      footer={null}
      title={t("launcher.title", "What do you want to do?")}
      className="tm-launcher"
      width={560}
      destroyOnClose
      focusTriggerAfterClose={returnFocus}
      afterOpenChange={(isOpen) => isOpen && inputRef.current?.focus()}
    >
      <label className="tm-visually-hidden" htmlFor={`${listId}-input`}>
        {t("launcher.label", "Say what you need, in your own words")}
      </label>
      <input
        id={`${listId}-input`}
        ref={inputRef}
        className="tm-launcher__input"
        type="text"
        autoComplete="off"
        spellCheck={false}
        placeholder={t("launcher.placeholder", "For example: someone is talking to me")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={results[active] ? optionId(active) : undefined}
      />
      <p className="tm-launcher__status" role="status" aria-live="polite">
        {status}
      </p>
      {!searching && results.length > 0 && <h3 className="tm-launcher__heading">{t("launcher.suggested", "Often used")}</h3>}
      <ul id={listId} role="listbox" className="tm-launcher__list" aria-label={t("launcher.results", "Results")}>
        {results.map((f, i) => (
          <li
            key={f.id}
            id={optionId(i)}
            role="option"
            aria-selected={i === active}
            className={`tm-launcher__option${i === active ? " is-active" : ""}`}
            onMouseEnter={() => setActive(i)}
            onClick={() => go(f)}
          >
            <span className="tm-launcher__icon" aria-hidden="true">
              {featureIcon(f.icon)}
            </span>
            <span className="tm-launcher__text">
              <span className="tm-launcher__name">{f.name}</span>
              <span className="tm-launcher__desc">{f.hint || f.description}</span>
            </span>
            <span className="tm-launcher__where">{destinationName(f.destination)}</span>
          </li>
        ))}
      </ul>
      <p className="tm-launcher__keys" aria-hidden="true">
        {t("launcher.keys", "↑ ↓ to move · Enter to open · Esc to close")}
      </p>
    </Modal>
  );
}
