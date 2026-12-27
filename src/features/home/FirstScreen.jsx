import React, { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { Alert, Button } from "antd";
import { MessageOutlined } from "@ant-design/icons";
import useStillHere from "../../hooks/useStillHere";
import useNavFlags from "../registry/useNavFlags";
import { availableFeatures } from "../registry/features";
import { featureIcon } from "../launcher/icons";
import usePreferences from "../preferences/store";
import {
  DEFAULT_SETUP,
  PERSONAL,
  chosenLocationValue,
  isPrivate,
  readLastSetup,
  startConversation,
  venueLocations,
} from "../conversation/setup";
import { START_WITH } from "./onboarding";
import "./home.css";

/**
 * The first screen's quick ways in (TM-HOME-001), in the required order. Each needs a registry
 * feature this person can open (TM-INV-014), so "Sign recognition" shows only where the
 * translator does. `start`: begins a conversation with the saved setup instead of opening a page.
 */
export const QUICK_WAYS = [
  { key: "live-captions", feature: "conversation", start: "captions", label: "Live captions", hint: "See what the other person says as text. You start the microphone.", icon: "message", color: "#1677ff" },
  { key: "type-to-speak", feature: "speaking-for-me", label: "Type to speak", hint: "Type or tap a saved phrase, and the phone says it out loud.", icon: "sound", color: "#08979c" },
  { key: "sign-recognition", feature: "translate", label: "Sign recognition", hint: "Sign to the camera; the signs it knows become text and speech.", icon: "translate", color: "#531dab" },
  { key: "understand-document", feature: "explain", label: "Understand a document", hint: "Take a photo of a letter or form and read it in plain English.", icon: "document", color: "#d46b08" },
];

/** The setup Home's start button uses: the last one started on this device, or the defaults. */
export function savedSetup(prefs) {
  return readLastSetup() || { ...DEFAULT_SETUP, plainLanguage: Boolean(prefs?.communication?.plain_language) };
}

/** The saved setup in words, so the person knows what one tap will do. */
export function describeSetup(setup, startWith) {
  const phones = setup.mode === "two_device" ? "two phones (you get a code to share)" : "this phone, shared";
  const who = setup.role === "partner" ? "you speak" : "you read and type";
  const opens = (START_WITH.find((c) => c.value === startWith) || START_WITH[0]).label.toLowerCase();
  return `Uses ${phones}; ${who}; starts with ${opens}.`;
}

/**
 * For staff (people with venue locations): which location one tap starts the conversation for,
 * and whether that location's private mode is on, so nobody starts one for a venue without seeing
 * it (W-9). Uses the same rule as the start itself (chosenLocationValue). Null without locations.
 */
export function describeWhere(setup, locations) {
  if (!locations?.length) return null;
  const value = chosenLocationValue(setup.location, locations);
  if (value === PERSONAL) return "For you, not for a location.";
  const name = locations.find((l) => l.id === value)?.name || "your location";
  return isPrivate(value, locations)
    ? `For ${name}. Private mode is on: what is said stays on TalkMotion's servers and these phones, and the words are deleted shortly after the conversation ends.`
    : `For ${name}. Private mode is off at this location.`;
}

/**
 * Home's first screen with the `destinations` flag (WP5-1, WP5-5): one primary action that starts a
 * conversation with the saved setup (TM-HOME-004), "Set up differently" next to it, then the quick
 * ways in. Without Conversation Mode only the quick ways this person can open are shown.
 */
export default function FirstScreen() {
  const navigate = useNavigate();
  const stillHere = useStillHere();
  const flags = useNavFlags();
  const [prefs] = usePreferences();
  const orgs = useSelector((state) => state.apiAuth?.user?.orgs);
  // Conversations are created by the API. Without an API sign-in (classic-only session) one tap
  // opens the setup page, which asks the person to sign in, instead of failing (R-4).
  const apiSignedIn = useSelector((state) => state.apiAuth?.status === "authenticated");
  const locations = useMemo(() => venueLocations(orgs), [orgs]);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const open = useMemo(() => new Set(availableFeatures(flags).map((f) => f.id)), [flags]);
  const canTalk = open.has("conversation");
  const ways = QUICK_WAYS.filter((w) => open.has(w.feature));
  const setup = savedSetup(prefs);
  const startWith = prefs?.communication?.start_mode || "captions";
  const where = apiSignedIn ? describeWhere(setup, locations) : null;
  const startNotes = where ? "tm-first-setup tm-first-where" : "tm-first-setup";

  const start = async (key, mode) => {
    if (!apiSignedIn) {
      navigate("/conversation");
      return;
    }
    setBusy(key);
    setError(null);
    try {
      const next = await startConversation(setup, { locations, startWith: mode, remember: true, stillHere });
      if (next) navigate(next.path, { state: next.state });
    } catch (err) {
      setError(err?.message || "The conversation could not be started.");
      setBusy(null);
    }
  };

  return (
    <section className="tm-first" aria-labelledby="tm-first-heading">
      <h2 id="tm-first-heading" className="tm-visually-hidden">
        Start
      </h2>
      {canTalk && (
        <div className="tm-first__start">
          <Button
            type="primary"
            size="large"
            className="tm-first__primary"
            icon={<MessageOutlined aria-hidden />}
            loading={busy === "start"}
            disabled={Boolean(busy)}
            aria-describedby={startNotes}
            onClick={() => start("start", startWith)}
          >
            Start a conversation
          </Button>
          <p id="tm-first-setup" className="tm-first__setup">
            {apiSignedIn ? describeSetup(setup, startWith) : "You will be asked to sign in first."}
          </p>
          {where && (
            <p id="tm-first-where" className="tm-first__where" role="note">
              {where}
            </p>
          )}
          <Link to="/conversation" className="tm-first__other">
            Set up differently
          </Link>
        </div>
      )}
      {error && <Alert type="error" showIcon message={error} className="tm-first__error" />}
      {ways.length > 0 && (
        <ul className="tm-tasks tm-first__ways" aria-label="Quick ways in">
          {ways.map((way) => (
            <li key={way.key}>
              <button
                type="button"
                className="tm-task"
                style={{ "--tm-accent": way.color }}
                disabled={Boolean(busy)}
                aria-busy={busy === way.key || undefined}
                aria-describedby={way.start && where ? "tm-first-where" : undefined}
                onClick={() => {
                  if (way.start) start(way.key, way.start);
                  else navigate(availableFeatures(flags).find((f) => f.id === way.feature).route);
                }}
              >
                <span className="tm-task__icon" aria-hidden="true">
                  {featureIcon(way.icon)}
                </span>
                <span>
                  <span className="tm-task__label">{way.label}</span>
                  <span className="tm-task__hint">{way.hint}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
