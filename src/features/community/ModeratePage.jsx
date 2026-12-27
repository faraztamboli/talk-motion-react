import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Input, Skeleton } from "antd";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { decide, getDesk, getMe, listModerators, nameModerator, removeModerator, undoAction } from "./api";
import Closed from "./Closed";
import { PostBody } from "./Post";
import { HERE, REASONS, day, moment, useReason } from "./words";
import "./community.css";

const WHY = Object.fromEntries(REASONS);

const RuleList = PropTypes.arrayOf(PropTypes.shape({ key: PropTypes.string, text: PropTypes.string }));

/** One decision about a post or a person. Hiding and stopping need the rule; nothing is chosen beforehand. */
function Decide({ item, rules, onDecide }) {
  const { t } = useTranslation();
  const [what, setWhat] = useState("");
  const [rule, setRule] = useState("");
  const [days, setDays] = useState("7");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const about = item.name || t("community.desk.someone", "someone who has left");
  const choices = [
    ["keep", item.about === "person" ? t("community.desk.keepPerson", "Nothing needs to be done") : t("community.desk.keep", "It can stay")],
    ...(item.post ? [["hide", t("community.desk.hide", "Hide it")]] : []),
    ...(item.name || item.post
      ? [["suspend", item.post ? t("community.desk.suspendHide", "Hide it, and stop this person from writing") : t("community.desk.suspend", "Stop this person from writing")]]
      : []),
  ];
  const submit = async (e) => {
    e.preventDefault();
    if (!what) return setError(t("community.desk.needWhat", "Choose what to do."));
    if (what !== "keep" && !rule) return setError(t("community.desk.needRule", "Choose the rule it is about. The person reads it."));
    setBusy(true);
    setError(null);
    await onDecide({
      report_id: item.reports[0].id,
      decision: what,
      rule: what === "keep" ? null : rule,
      days: what === "suspend" && days ? Number(days) : null,
      note: note.trim(),
    });
    setBusy(false); // still there when it was not saved
    return undefined;
  };
  const ids = item.reports[0].id;
  const save = t("community.desk.save", "Save the decision");
  return (
    <form onSubmit={submit} noValidate>
      <fieldset className="community-choices">
        <legend>{t("community.desk.what", "What do you decide?")}</legend>
        {choices.map(([key, words]) => (
          <label key={key} className="community-check">
            <input type="radio" name={`${ids}-what`} checked={what === key} onChange={() => setWhat(key)} />
            <span>{words}</span>
          </label>
        ))}
      </fieldset>
      {what && what !== "keep" && (
        <label className="community-field">
          {t("community.desk.rule", "Which rule? The person reads it.")}
          <select className="community-select" value={rule} onChange={(e) => setRule(e.target.value)}>
            <option value="">{t("community.desk.choose", "Choose a rule")}</option>
            {rules.map((r) => (
              <option key={r.key} value={r.key}>
                {r.text}
              </option>
            ))}
          </select>
        </label>
      )}
      {what === "suspend" && (
        <label className="community-field">
          {t("community.desk.days", "For how long?")}
          <select className="community-select" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="7">{t("community.desk.days7", "7 days")}</option>
            <option value="30">{t("community.desk.days30", "30 days")}</option>
            <option value="">{t("community.desk.daysOpen", "Until a moderator ends it")}</option>
          </select>
        </label>
      )}
      {what === "suspend" && item.suspended && (
        <p>{t("community.desk.notShorter", "A shorter time does not shorten what is decided already. That can be ended in the list below.")}</p>
      )}
      <label className="community-field">
        {t("community.desk.note", "A note for the other moderators, if you want to")}
        <Input.TextArea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && (
        <p role="alert" className="community-error">
          {error}
        </p>
      )}
      <Button type="primary" htmlType="submit" loading={busy} aria-label={`${save}: ${about}`}>
        {save}
      </Button>
    </form>
  );
}

const ItemShape = PropTypes.shape({
  about: PropTypes.oneOf(["post", "answer", "person"]).isRequired,
  urgent: PropTypes.bool,
  name: PropTypes.string,
  suspended: PropTypes.object,
  decided_before: PropTypes.number,
  post: PropTypes.object,
  reports: PropTypes.arrayOf(PropTypes.object).isRequired,
  people: PropTypes.number,
  yours: PropTypes.bool,
});

Decide.propTypes = { item: ItemShape.isRequired, rules: RuleList.isRequired, onDecide: PropTypes.func.isRequired };

function Item({ item, rules, onDecide }) {
  const { t } = useTranslation();
  const name = item.name || t("community.desk.someone", "someone who has left");
  const title = {
    post: t("community.desk.post", { defaultValue: "A post by {{name}}", name }),
    answer: t("community.desk.answer", { defaultValue: "An answer by {{name}}", name }),
    person: t("community.desk.person", { defaultValue: "The person {{name}}", name }),
  }[item.about];
  // The copies are what was reported; a post cannot be changed, so they differ only when it is gone.
  const copy = item.reports[0];
  const n = item.reports.length;
  return (
    <li className="community-box">
      <h3>{title}</h3>
      {item.urgent && (
        <p>
          <strong>{t("community.desk.urgent", "Someone may be in danger. Look at this first.")}</strong>
        </p>
      )}
      {item.about !== "person" && (
        <blockquote className="community-note">
          <PostBody text={copy.copy_text} videoId={copy.copy_video_id} name={name} />
        </blockquote>
      )}
      {item.about !== "person" && !item.post && <p>{t("community.desk.deleted", "It has been deleted since. This is the copy from the report.")}</p>}
      {item.post?.hidden && <p>{t("community.desk.waiting", "Nobody else can see it until you decide.")}</p>}
      {item.suspended && (
        <p>
          {item.suspended.until
            ? t("community.desk.stoppedUntil", { defaultValue: "This person cannot write until {{day}}.", day: day(item.suspended.until) })
            : t("community.desk.stoppedOpen", "This person cannot write until a moderator ends it.")}
        </p>
      )}
      {item.decided_before > 0 && (
        <p>{t("community.desk.before", { defaultValue: "Moderators decided against something of theirs before: {{n}} times.", n: item.decided_before })}</p>
      )}
      <h4>
        {t("community.desk.reports", { defaultValue: "Reports ({{n}})", n })}
        {n > 1 && (
          <>
            {", "}
            {item.people === 1
              ? t("community.desk.fromOne", "all from one person")
              : t("community.desk.fromPeople", { defaultValue: "from {{people}} people", people: item.people })}
          </>
        )}
      </h4>
      <ul>
        {item.reports.map((r) => (
          <li key={r.id}>
            <strong>{t(`community.reason.${r.reason}`, WHY[r.reason] || r.reason)}</strong>, {day(r.at)}.{" "}
            <span className="community-text" dir="auto">
              {r.note}
            </span>
          </li>
        ))}
      </ul>
      {item.yours ? (
        <p>{t("community.desk.yours", "Only you reported this. Another moderator has to decide.")}</p>
      ) : (
        <Decide item={item} rules={rules} onDecide={onDecide} />
      )}
    </li>
  );
}

Item.propTypes = { item: ItemShape.isRequired, rules: RuleList.isRequired, onDecide: PropTypes.func.isRequired };

/** What was decided, newest first. A mistake is put right here; the first decision stays in the list. */
function Recent({ actions, rules, act, focusAfter }) {
  const { t } = useTranslation();
  const did = {
    keep: t("community.did.keep", "It can stay"),
    hide: t("community.did.hide", "Hidden"),
    suspend: t("community.did.suspend", "Stopped from writing"),
    show_again: t("community.did.showAgain", "Shown again"),
    end_suspension: t("community.did.end", "May write again"),
  };
  const back = {
    show_again: t("community.undo.showAgain", "Show it again"),
    end_suspension: t("community.undo.end", "Let them write again"),
  };
  return (
    <section>
      <h2>{t("community.desk.recent", "What moderators decided")}</h2>
      {actions.length === 0 && <p>{t("community.desk.noRecent", "Nothing yet.")}</p>}
      <ul className="community-plainlist">
        {actions.map((a) => {
          const name = a.name || t("community.desk.someone", "someone who has left");
          return (
            <li key={a.id} className="community-row">
              <span>
                <strong>{did[a.action]}</strong>: {name}. {moment(a.at)}
                {a.by && <>, {a.by}</>}.{a.rule && <> {rules.find((r) => r.key === a.rule)?.text || a.rule}</>}
                {a.action === "suspend" && (
                  <> {a.days ? t("community.desk.forDays", { defaultValue: "For {{n}} days.", n: a.days }) : t("community.desk.daysOpen", "Until a moderator ends it")}</>
                )}
                {a.note && <> {a.note}</>}
              </span>
              {a.undo.map((what) => (
                <AccessibleConfirm
                  key={what}
                  title={what === "show_again" ? t("community.undo.askShow", "Show this to everyone again?") : t("community.undo.askEnd", { defaultValue: "Let {{name}} write again?", name })}
                  description={t("community.undo.what", "Your name and the time go in this list.")}
                  okText={back[what]}
                  onConfirm={() => act(() => undoAction(a.id, what), t("community.undo.done", "Saved."))}
                  focusAfter={focusAfter}
                >
                  <Button aria-label={`${back[what]}: ${name}`}>{back[what]}</Button>
                </AccessibleConfirm>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

Recent.propTypes = {
  actions: PropTypes.arrayOf(PropTypes.object).isRequired,
  rules: RuleList.isRequired,
  act: PropTypes.func.isRequired,
  focusAfter: PropTypes.func.isRequired,
};

/** Who may moderate. Only platform admins see this; nobody is on it until one of them names somebody. */
function Moderators({ onChanged }) {
  const { t } = useTranslation();
  const reason = useReason();
  const [people, setPeople] = useState(null); // null: not an admin, or not read yet
  const [username, setUsername] = useState("");
  const [basis, setBasis] = useState("");
  const [error, setError] = useState(null);
  const titleRef = useRef(null);
  useEffect(() => {
    listModerators().then(setPeople, () => setPeople(null));
  }, []);
  if (!people) return null;
  const run = async (work) => {
    setError(null);
    try {
      await work();
      onChanged();
    } catch (err) {
      setError(err.status === 404 ? t("community.team.nobody", "There is no account with that username.") : reason(err));
    }
  };
  const add = (e) => {
    e.preventDefault();
    run(async () => {
      setPeople(await nameModerator(username.trim(), basis.trim()));
      setUsername("");
      setBasis("");
    });
  };
  const remove = (person) =>
    run(async () => {
      await removeModerator(person.user_id);
      setPeople((all) => all.filter((p) => p.user_id !== person.user_id));
    });
  const removeText = t("community.team.remove", "Remove");
  return (
    <section className="community-box">
      <h2 ref={titleRef} tabIndex={-1}>
        {t("community.team.title", "Moderators")}
      </h2>
      <p>
        {t(
          "community.team.note",
          "People who have agreed to read reports and decide. Nobody can write in the community while there are too few of them."
        )}
      </p>
      {people.length === 0 && <p>{t("community.team.none", "Nobody has been named yet.")}</p>}
      <ul className="community-plainlist">
        {people.map((p) => (
          <li key={p.user_id} className="community-row">
            <span>
              <strong>{p.display_name}</strong> ({p.username}): {p.basis}.{" "}
              {t("community.team.since", { defaultValue: "Named on {{day}}.", day: day(p.added_at) })}
              {p.suspended && <> {t("community.team.stopped", "Cannot write now, so they decide nothing and do not count.")}</>}
            </span>
            <AccessibleConfirm
              title={t("community.team.removeAsk", "Stop this person from being a moderator?")}
              description={t("community.team.removeWhat", "What they decided stays as it is. With too few moderators nobody can write.")}
              okText={removeText}
              onConfirm={() => remove(p)}
              focusAfter={() => titleRef.current}
            >
              <Button danger aria-label={`${removeText}: ${p.display_name}`}>
                {removeText}
              </Button>
            </AccessibleConfirm>
          </li>
        ))}
      </ul>
      <form onSubmit={add}>
        <label className="community-field">
          {t("community.team.username", "Username")}
          <Input value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="community-field">
          {t("community.team.basis", "Why can this person be a moderator?")}
          <Input value={basis} maxLength={300} onChange={(e) => setBasis(e.target.value)} />
        </label>
        {error && (
          <p role="alert" className="community-error">
            {error}
          </p>
        )}
        <Button htmlType="submit" disabled={!username.trim() || !basis.trim()}>
          {t("community.team.add", "Name as a moderator")}
        </Button>
      </form>
    </section>
  );
}

Moderators.propTypes = { onChanged: PropTypes.func.isRequired };

/** /community/moderate: reports and decisions, for named moderators; and who they are, for platform admins. */
export default function ModeratePage() {
  const { t } = useTranslation();
  const reason = useReason();
  const [me, setMe] = useState(null);
  const [desk, setDesk] = useState(null);
  const [error, setError] = useState(null);
  const [said, setSaid] = useState("");
  const titleRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const who = await getMe();
      const got = who.moderator ? await getDesk() : null;
      setMe(who);
      setDesk(got);
      setError(null);
      return true;
    } catch (err) {
      setError(reason(err));
      return false;
    }
  }, [reason]);
  useEffect(() => {
    load();
  }, [load]);

  /** Whatever the answer, the list is read again: another moderator may have decided meanwhile. */
  const act = async (work, done) => {
    setSaid("");
    let problem = null;
    try {
      await work();
    } catch (err) {
      problem = reason(err);
    }
    const read = await load();
    if (problem) setError(problem);
    else if (read) setSaid(done);
    titleRef.current?.focus();
  };

  return (
    <div className="community-page">
      <p>
        <Link className="community-link" to={HERE}>
          {t("community.back", "Back to all posts")}
        </Link>
      </p>
      <h1 ref={titleRef} tabIndex={-1}>
        {t("community.desk.title", "Reports to decide")}
      </h1>
      <p role="status">{said}</p>
      {error && <Alert type="warning" showIcon message={error} action={<Button onClick={load}>{t("community.again", "Try again")}</Button>} />}
      {!me && !error && <Skeleton active />}
      {me && <Closed why={me.closed_because} />}
      {me && !me.moderator && (
        <p>
          {me.suspended
            ? t("community.desk.stoppedToo", "You cannot write here now. Until that ends you cannot read or decide about reports either.")
            : t("community.desk.closed", "Only people named as moderators can read reports.")}
        </p>
      )}
      {me && desk && (
        <>
          <p>{t("community.desk.intro", "You are not told who reported. Reports about you are not shown here; the other moderators have them. Look at the video too, when there is one.")}</p>
          {desk.items.length === 0 && <p>{t("community.desk.none", "There are no open reports.")}</p>}
          {desk.more && <p>{t("community.desk.more", "There are more. They appear when these are decided.")}</p>}
          <ul className="community-plainlist">
            {desk.items.map((item) => (
              <Item
                key={item.reports[0].id}
                item={item}
                rules={me.rules}
                onDecide={(body) => act(() => decide(body), t("community.desk.saved", "Your decision is saved."))}
              />
            ))}
          </ul>
          <Recent actions={desk.recent} rules={me.rules} act={act} focusAfter={() => titleRef.current} />
        </>
      )}
      <Moderators onChanged={load} />
    </div>
  );
}
