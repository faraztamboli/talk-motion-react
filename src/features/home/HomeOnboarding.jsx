import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Space } from "antd";
import usePreferences, { setPreference, setPreferences } from "../preferences/store";
import OnboardingForm from "./OnboardingForm";
import { answersFrom, answersToChanges } from "./onboarding";
import "./home.css";

const DONE = {
  done: "Saved. You can change these answers any time in Me, under Home and starting a conversation.",
  skipped: "Skipped. You can answer the questions any time in Me, under Home and starting a conversation.",
};

/**
 * Home's optional first-time questions (WP5-5, TM-ONB-001), in place of the Getting started list
 * when the `destinations` flag is on. Shown until the person answers or skips; never again after.
 * Someone who skips gets the communication-first Home.
 */
export default function HomeOnboarding() {
  const [prefs] = usePreferences();
  const [open, setOpen] = useState(false);
  const [finished, setFinished] = useState(null); // "done" | "skipped", this visit only
  const doneRef = useRef(null);
  const formRef = useRef(null);

  useEffect(() => {
    if (finished) doneRef.current?.focus();
  }, [finished]);

  // The button that opened the questions is gone: focus goes to the first question's first
  // choice, so keyboard and screen-reader users are taken to it (R-5).
  useEffect(() => {
    if (open) formRef.current?.querySelector("input")?.focus();
  }, [open]);

  if (finished) {
    return (
      <p className="tm-onb__done" ref={doneRef} tabIndex={-1} role="status">
        {DONE[finished]} <Link to="/me/start">Change them now</Link>
      </p>
    );
  }
  if (prefs.onboarding?.state !== "not_started") return null;

  const save = (answers) => {
    setPreferences(answersToChanges(answers, "done"));
    setFinished("done");
  };
  const skip = () => {
    setPreference("onboarding.state", "skipped");
    setFinished("skipped");
  };

  return (
    <section className="tm-onb-card" aria-labelledby="tm-onb-heading">
      <h2 id="tm-onb-heading" className="tm-onb-card__title">
        Make Home yours
      </h2>
      <p className="tm-onb-card__text">
        Three optional questions about what you want to do. Your answers decide what Home shows and how a conversation
        starts.
      </p>
      {open ? (
        <div ref={formRef}>
          <OnboardingForm initial={answersFrom(prefs)} onSave={save} onCancel={skip} saveLabel="Save my answers" cancelLabel="Skip" />
        </div>
      ) : (
        <Space wrap>
          <Button type="primary" size="large" onClick={() => setOpen(true)}>
            Answer 3 questions
          </Button>
          <Button size="large" onClick={skip}>
            Skip
          </Button>
        </Space>
      )}
    </section>
  );
}
