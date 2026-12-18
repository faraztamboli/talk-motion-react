import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import usePreferences, { setPreferences } from "../preferences/store";
import MetaDecorator from "../../components/MetaDecorator";
import OnboardingForm from "./OnboardingForm";
import { answersFrom, answersToChanges } from "./onboarding";
import "./home.css";

/**
 * /me/start: change the onboarding answers (WP5-5, TM-ONB-001: "editable later"): what Home
 * shows, how the other person's words appear, and what a conversation starts with.
 */
export default function HomeSetupPage() {
  const [prefs] = usePreferences();
  const [saved, setSaved] = useState(0);
  const savedRef = useRef(null);

  useEffect(() => {
    if (saved) savedRef.current?.focus();
  }, [saved]);

  const save = (answers) => {
    setPreferences(answersToChanges(answers, "done"));
    setSaved((n) => n + 1);
  };

  return (
    <>
      <MetaDecorator title="Home and starting a conversation - TalkMotion" description="Choose what Home shows and how a conversation starts" />
      <div className="layout-bg mh-100vh tm-onb-page">
        <h1 className="tm-onb-page__title">Home and starting a conversation</h1>
        <p>
          These answers decide what Home shows and how a conversation opens. Nothing here is about you, only about how
          you use the app.
        </p>
        {/* key: a fresh form after each save, so it shows what was stored. */}
        <OnboardingForm key={saved} initial={answersFrom(prefs)} onSave={save} saveLabel="Save" />
        {saved > 0 && (
          <p className="tm-onb__done" ref={savedRef} tabIndex={-1} role="status">
            Saved. <Link to="/dashboard">Go to Home</Link>
          </p>
        )}
      </div>
    </>
  );
}
