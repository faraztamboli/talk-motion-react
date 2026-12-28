import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Input, Skeleton } from "antd";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { closeReport, getDesk, listReviewers, nameReviewer, removeReviewer, reviewRecording } from "./api";
import SignVideo from "./SignVideo";
import { HERE, REASONS, day, useReason } from "./words";
import "./signDictionary.css";

const WHY = Object.fromEntries(REASONS);

/** A decision. Without a note nothing can be sent back: the person has to know what to correct. */
function Decide({ name, approve, returnText, onDecide }) {
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(null);
  const right = t("signs.check.approve", "The sign is right");
  const decide = async (decision) => {
    setBusy(decision);
    await onDecide(decision, note.trim());
    setBusy(null);
  };
  return (
    <>
      <label className="signs-field">
        {t("signs.check.note", "What is not right? The person who recorded it reads this.")}
        <Input.TextArea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="signs-actions">
        {approve && (
          <Button
            type="primary"
            loading={busy === "approved"}
            disabled={Boolean(busy)}
            onClick={() => decide("approved")}
            aria-label={`${right}. ${name}`}
          >
            {right}
          </Button>
        )}
        <Button
          loading={busy === "returned"}
          disabled={Boolean(busy) || !note.trim()}
          onClick={() => decide("returned")}
          aria-label={`${returnText}. ${name}`}
        >
          {returnText}
        </Button>
      </div>
    </>
  );
}

Decide.propTypes = {
  name: PropTypes.string.isRequired,
  approve: PropTypes.bool,
  returnText: PropTypes.string.isRequired,
  onDecide: PropTypes.func.isRequired,
};

/** Who may check signs. Only platform admins see this; nobody is on it until one of them names somebody. */
function Reviewers() {
  const { t } = useTranslation();
  const reason = useReason();
  const [people, setPeople] = useState(null); // null: not an admin, or not read yet
  const [username, setUsername] = useState("");
  const [basis, setBasis] = useState("");
  const [error, setError] = useState(null);
  const titleRef = useRef(null);
  useEffect(() => {
    listReviewers().then(setPeople, () => setPeople(null));
  }, []);
  if (!people) return null;

  const run = async (work) => {
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err.status === 404 ? t("signs.reviewers.nobody", "There is no account with that username.") : reason(err));
    }
  };
  const add = (e) => {
    e.preventDefault();
    run(async () => {
      setPeople(await nameReviewer(username.trim(), basis.trim()));
      setUsername("");
      setBasis("");
    });
  };
  const remove = (person) =>
    run(async () => {
      await removeReviewer(person.user_id);
      setPeople((all) => all.filter((p) => p.user_id !== person.user_id));
    });
  const removeText = t("signs.reviewers.remove", "Remove");

  return (
    <section className="signs-box">
      <h2 ref={titleRef} tabIndex={-1}>
        {t("signs.reviewers.title", "Sign reviewers")}
      </h2>
      <p>
        {t(
          "signs.reviewers.note",
          "People who are fluent in American Sign Language and have agreed to check signs. Only they can say that a sign is right."
        )}
      </p>
      {people.length === 0 && <p>{t("signs.reviewers.none", "Nobody has been named yet, so nothing can be checked or shown.")}</p>}
      <ul className="signs-plainlist">
        {people.map((p) => (
          <li key={p.user_id} className="signs-row">
            <span>
              <strong>{p.display_name}</strong> ({p.username}): {p.basis}
              {". "}
              {t("signs.reviewers.since", { defaultValue: "Named on {{day}}.", day: day(p.added_at) })}
            </span>
            <AccessibleConfirm
              title={t("signs.reviewers.removeAsk", "Stop this person from checking signs?")}
              description={t("signs.reviewers.removeWhat", "What they decided before stays as it is.")}
              okText={removeText}
              onConfirm={() => remove(p)}
              focusAfter={() => titleRef.current}
            >
              <Button danger aria-label={`${removeText}. ${p.display_name}`}>
                {removeText}
              </Button>
            </AccessibleConfirm>
          </li>
        ))}
      </ul>
      <form onSubmit={add}>
        <label className="signs-field">
          {t("signs.reviewers.username", "Username")}
          <Input value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="signs-field">
          {t("signs.reviewers.basis", "Why can this person check signs?")}
          <Input value={basis} maxLength={300} onChange={(e) => setBasis(e.target.value)} />
        </label>
        {error && (
          <p role="alert" className="signs-error">
            {error}
          </p>
        )}
        <Button htmlType="submit" disabled={!username.trim() || !basis.trim()}>
          {t("signs.reviewers.add", "Name as a sign reviewer")}
        </Button>
      </form>
    </section>
  );
}

/** Said only when there are more than the server sends at once: the oldest come first. */
function More({ shown, all }) {
  const { t } = useTranslation();
  if (!(all > shown)) return null;
  return (
    <p>
      {t("signs.check.more", {
        defaultValue: "These are the {{shown}} oldest of {{all}}. The next ones appear when these are done.",
        shown,
        all,
      })}
    </p>
  );
}

More.propTypes = { shown: PropTypes.number.isRequired, all: PropTypes.number };

/** /learn/dictionary/check: recordings to check and reports of wrong signs, for named sign reviewers. */
export default function CheckPage() {
  const { t } = useTranslation();
  const reason = useReason();
  const [desk, setDesk] = useState(null);
  const [closed, setClosed] = useState(false); // signed in, but not a reviewer
  const [error, setError] = useState(null);
  const [said, setSaid] = useState("");
  const titleRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setDesk(await getDesk());
      setError(null);
    } catch (err) {
      if (err.status === 403) setClosed(true);
      else setError(reason(err));
    }
  }, [reason]);
  useEffect(() => {
    load();
  }, [load]);

  /** Whatever the answer, the list is read again: somebody else may have decided meanwhile. */
  const act = async (work, done) => {
    setSaid("");
    let problem = null;
    try {
      await work();
    } catch (err) {
      problem = reason(err);
    }
    await load();
    if (problem) setError(problem);
    else setSaid(done);
    titleRef.current?.focus();
  };
  const decide = (id, version, name) => (decision, note) =>
    act(
      () => reviewRecording(id, version, decision, note),
      decision === "approved"
        ? t("signs.check.approved", { defaultValue: "Saved: the sign is right. {{name}}", name })
        : t("signs.check.returned", { defaultValue: "Sent back: {{name}}", name })
    );
  const closeText = t("signs.check.close", "Close the report");

  return (
    <div className="signs-page">
      <p>
        <Link to={HERE}>{t("signs.back", "Back to the dictionary")}</Link>
      </p>
      <h1 ref={titleRef} tabIndex={-1}>
        {t("signs.check.title", "Check sign recordings")}
      </h1>
      <p role="status">{said}</p>
      {error && <Alert type="warning" showIcon message={error} action={<Button onClick={load}>{t("signs.again", "Try again")}</Button>} />}
      {closed && <p>{t("signs.check.closed", "Only people named as sign reviewers can check recordings.")}</p>}
      {!desk && !closed && !error && <Skeleton active />}
      {desk && !closed && (
        <>
          <section>
            <h2>{t("signs.check.waiting", "Waiting to be checked")}</h2>
            {desk.waiting.length === 0 && <p>{t("signs.check.noneWaiting", "Nothing is waiting.")}</p>}
            <More shown={desk.waiting.length} all={desk.waiting_count} />
            <ul className="signs-plainlist">
              {desk.waiting.map((w) => {
                const name = `${w.word}: ${w.meaning} (${w.region ? `${w.variant}, ${w.region}` : w.variant})`;
                return (
                  <li key={`${w.id}-${w.version}`} className="signs-box">
                    <h3>{name}</h3>
                    <SignVideo url={w.video_url} label={t("signs.check.video", { defaultValue: "Recording to check: {{name}}", name })} />
                    {w.own ? (
                      <p>{t("signs.check.own", "This is your own recording. Another reviewer has to check it.")}</p>
                    ) : (
                      <Decide name={name} approve returnText={t("signs.check.return", "Send it back")} onDecide={decide(w.id, w.version, name)} />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
          <section>
            <h2>{t("signs.check.reports", "Reports of wrong signs")}</h2>
            <p>{t("signs.check.notYours", "Reports about your own recordings are not listed here. The other reviewers see them.")}</p>
            {desk.reports.length === 0 && <p>{t("signs.check.noneReported", "There are no open reports.")}</p>}
            <More shown={desk.reports.length} all={desk.report_count} />
            <ul className="signs-plainlist">
              {desk.reports.map((r) => (
                <li key={r.id} className="signs-box">
                  <h3>{r.word}</h3>
                  <p>
                    {r.library && t("signs.check.library", "A video from TalkMotion's library, which nobody has checked")}
                    {r.generated && t("signs.check.generated", "Signed by the computer (avatar)")}
                    {!r.library && !r.generated && t("signs.check.recording", "A recording in the dictionary")}
                  </p>
                  <p>
                    <strong>{t(`signs.report.reason.${r.reason}`, WHY[r.reason] || r.reason)}</strong> {r.note}
                  </p>
                  {r.reason === "not_allowed" && r.status === "approved" && (
                    <p>
                      {t(
                        "signs.check.held",
                        "It is out of the dictionary until every report of this kind about it is closed. Closing them puts it back. If it should not be there, take it out first."
                      )}
                    </p>
                  )}
                  {r.video_url && (
                    <SignVideo url={r.video_url} label={t("signs.check.reported", { defaultValue: "The reported recording for {{word}}", word: r.word })} />
                  )}
                  {r.video_url && r.status === "approved" && (
                    <Decide
                      name={r.word}
                      returnText={t("signs.check.takeOut", "Take it out of the dictionary")}
                      onDecide={decide(r.recording_id, r.version, r.word)}
                    />
                  )}
                  <Button
                    aria-label={`${closeText}. ${r.word}`}
                    onClick={() => act(() => closeReport(r.id), t("signs.check.closedReport", "The report is closed."))}
                  >
                    {closeText}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <Reviewers />
    </div>
  );
}
