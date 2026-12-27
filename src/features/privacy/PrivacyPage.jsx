import React, { useCallback, useEffect, useId, useState } from "react";
import { Alert, Button, Skeleton } from "antd";
import { DeleteOutlined, DownloadOutlined, LockOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { notices } from "../../components/accessibility/notices";
import { useFlag } from "../../hooks/useFlag";
import { listMine } from "../signDictionary/api";
import { HERE as SIGNS } from "../signDictionary/words";
import { downloadMyData, getPrivacy, requestAccountDeletion, setKeepDays, withdrawAccountDeletion } from "./api";
import "../conversation/history.css";

/** "30" -> "30 days"; 365 -> "1 year"; null -> "Until I delete them". */
export function keepLabel(days, t) {
  if (days == null) return t("privacy.keepForever", "Until I delete them");
  if (days === 365) return t("privacy.keepYear", "1 year");
  return t("privacy.keepDays", { defaultValue: "{{n}} days", n: days });
}

/**
 * What the copy leaves out, in the order the file itself lists it (`not_in_this_copy`, written
 * by the server: server/api/app/services/history.py NOT_IN_THE_COPY). Kept in step by hand.
 */
export const NOT_IN_THE_COPY = [
  ["privacy.notVideos", "Videos, captions and subtitle designs, classes and courses, sign models, recordings of signs, and purchases. They are kept in an older part of TalkMotion that this copy does not read."],
  ["privacy.notRemoved", "Conversations you were removed from."],
  ["privacy.notDeletedWords", "The words of conversations whose words were deleted (private mode at a location)."],
  ["privacy.notPasswords", "Passwords, sign-in sessions, and which features are switched on for your account."],
  ["privacy.notCounts", "Counts of how much speech recognition, speech and AI your account used."],
  ["privacy.notBackups", "Copies in backups."],
];

/**
 * /me/privacy (Deaf-first WP13, flag history_privacy): what is kept and for how long, in exact
 * numbers that come from the server; a copy of the person's data; a request to delete the account.
 *
 * Nothing here happens by itself. A shorter "keep for" is saved only with the Save button, and
 * when it would delete conversations now the page says how many and asks first. The request to
 * delete the account is a request: a person at TalkMotion carries it out, and the page says so.
 */
export default function PrivacyPage() {
  const { t } = useTranslation();
  const ids = useId();
  const confirmedFacts = useFlag("confirmed_facts");
  const [facts, setFacts] = useState(null);
  const [error, setError] = useState(null);
  const [choice, setChoice] = useState(undefined); // undefined: as saved
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [said, setSaid] = useState("");

  const load = useCallback(() => {
    setError(null);
    getPrivacy()
      .then(setFacts)
      .catch((err) => setError(err.message));
  }, []);
  useEffect(load, [load]);
  // Videos the person offered to the sign dictionary. Without any there is nothing to say (404 or empty).
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    listMine().then((all) => setOffered(all.length > 0), () => {});
  }, []);

  const say = (message) => {
    setSaid(message);
    notices.success(message);
  };

  if (error && !facts) {
    return (
      <div className="priv-root">
        <h1>
          <LockOutlined aria-hidden /> {t("privacy.title", "Privacy and my data")}
        </h1>
        <Alert
          type="error"
          showIcon
          message={t("privacy.loadFailed", "This page could not be loaded.")}
          description={error}
          action={<Button onClick={load}>{t("history.tryAgain", "Try again")}</Button>}
        />
      </div>
    );
  }
  if (!facts) {
    return (
      <div className="priv-root">
        <h1>
          <LockOutlined aria-hidden /> {t("privacy.title", "Privacy and my data")}
        </h1>
        <Skeleton active />
      </div>
    );
  }

  const savedDays = facts.keep_conversations_days ?? null;
  const wanted = choice === undefined ? savedDays : choice;
  const changed = wanted !== savedDays;
  const wouldDelete = wanted == null ? 0 : Number(facts.older_than?.[String(wanted)] || 0);

  const saveKeep = async () => {
    setSaving(true);
    try {
      const next = await setKeepDays(wanted);
      setFacts(next);
      setChoice(undefined);
      say(
        next.keep_conversations_days == null
          ? t("privacy.savedForever", "Saved. Your conversations are kept until you delete them.")
          : t("privacy.savedDays", {
              defaultValue: "Saved. Conversations you started are kept for {{length}}.",
              length: keepLabel(next.keep_conversations_days, t),
            })
      );
    } catch (err) {
      notices.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    setCopying(true);
    try {
      const { conversations: n, leftOut } = await downloadMyData();
      const done =
        n === 1
          ? t("privacy.copiedOne", "Your copy is saved on this device. It has 1 conversation in it.")
          : t("privacy.copied", { defaultValue: "Your copy is saved on this device. It has {{n}} conversations in it.", n });
      // Said, not hidden in the file: the copy is not whole.
      say(
        leftOut
          ? `${done} ${t("privacy.copiedLeftOut", "Your older conversations are not in it: there are too many for one file.")}`
          : done
      );
    } catch (err) {
      notices.error(err.message);
    } finally {
      setCopying(false);
    }
  };

  const ask = async () => {
    try {
      const request = await requestAccountDeletion();
      setFacts((now) => ({ ...now, deletion_request: request }));
      say(t("privacy.asked", "Your request is recorded. A person at TalkMotion will carry it out."));
    } catch (err) {
      notices.error(err.message);
    }
  };
  const withdraw = async () => {
    try {
      await withdrawAccountDeletion();
      setFacts((now) => ({ ...now, deletion_request: null }));
      say(t("privacy.withdrawn", "Your request is taken back. Your account stays."));
    } catch (err) {
      notices.error(err.message);
    }
  };

  const saveButton = (
    <Button type="primary" size="large" loading={saving} disabled={!changed}>
      {t("privacy.saveKeep", "Save")}
    </Button>
  );

  return (
    <div className="priv-root">
      <h1>
        <LockOutlined aria-hidden /> {t("privacy.title", "Privacy and my data")}
      </h1>
      <p className="priv-note">
        {t("privacy.intro", "What TalkMotion keeps for your conversations, for how long, and what you can do about it.")}{" "}
        <Link to="/conversation/history">{t("conversation.history", "My conversations")}</Link>
      </p>
      <p className="hist-status" role="status">
        {said}
      </p>

      <section className="priv-section" aria-labelledby={`${ids}keep`}>
        <h2 id={`${ids}keep`}>{t("privacy.keepTitle", "How long my conversations are kept")}</h2>
        <fieldset className="priv-choice">
          <legend>{t("privacy.keepLegend", "Keep the conversations I started")}</legend>
          {[null, ...(facts.keep_choices || [])].map((days) => (
            <label key={String(days)}>
              <input
                type="radio"
                name={`${ids}keepfor`}
                checked={wanted === days}
                onChange={() => setChoice(days)}
              />
              <span>{keepLabel(days, t)}</span>
            </label>
          ))}
        </fieldset>
        <ul>
          <li>
            {facts.covered === 1
              ? t("privacy.coveredOne", "This is about 1 conversation now.")
              : t("privacy.covered", { defaultValue: "This is about {{n}} conversations now.", n: facts.covered })}
          </li>
          <li>
            {t(
              "privacy.keepCounted",
              "The time is counted from when a conversation ended. One that was never ended is counted from the last thing said in it, or from when it started if nothing was said."
            )}
          </li>
          <li>
            {t(
              "privacy.keepEveryone",
              "A conversation that is past its time is deleted for everyone in it, with everything that was said. That includes one that is still open."
            )}
          </li>
          <li>
            {t(
              "privacy.keepBookmarked",
              "A conversation you bookmarked is kept until you delete it yourself. Only your own bookmark does this: another person's bookmark does not keep a conversation you started."
            )}
          </li>
          <li>
            {t(
              "privacy.keepNotAbout",
              "It is not about conversations someone else started, conversations at a location, or lessons. Those are kept as the person or place that started them decides."
            )}
          </li>
        </ul>
        {changed && wouldDelete > 0 && (
          <p className="priv-warning" role="note">
            {wouldDelete === 1
              ? t("privacy.wouldDeleteOne", {
                  defaultValue: "With {{length}}, 1 conversation is older than that and will be deleted within about a minute of saving.",
                  length: keepLabel(wanted, t),
                })
              : t("privacy.wouldDelete", {
                  defaultValue: "With {{length}}, {{n}} conversations are older than that and will be deleted within about a minute of saving.",
                  length: keepLabel(wanted, t),
                  n: wouldDelete,
                })}
          </p>
        )}
        <div className="priv-buttons">
          {changed && wouldDelete > 0 ? (
            <AccessibleConfirm
              title={
                wouldDelete === 1
                  ? t("privacy.confirmDeleteOne", "Delete 1 conversation now?")
                  : t("privacy.confirmDelete", { defaultValue: "Delete {{n}} conversations now?", n: wouldDelete })
              }
              description={t(
                "privacy.confirmDeleteText",
                "They are deleted for everyone in them. This cannot be undone. Bookmark the ones you want to keep first."
              )}
              okText={t("privacy.confirmDeleteOk", "Save and delete them")}
              okButtonProps={{ danger: true }}
              onConfirm={saveKeep}
            >
              {saveButton}
            </AccessibleConfirm>
          ) : (
            React.cloneElement(saveButton, { onClick: saveKeep })
          )}
          {changed && (
            <Button size="large" onClick={() => setChoice(undefined)}>
              {t("privacy.discard", "Leave it as it was")}
            </Button>
          )}
        </div>
      </section>

      <section className="priv-section" aria-labelledby={`${ids}temp`}>
        <h2 id={`${ids}temp`}>{t("privacy.tempTitle", "A conversation that is not kept")}</h2>
        <p>
          {t(
            "privacy.tempHow",
            "When you start a conversation you can choose “Do not keep this conversation”. Everyone in it is told."
          )}
        </p>
        <ul>
          <li>
            {t("privacy.tempDeleted", {
              defaultValue: "It is deleted for everyone in it {{n}} minutes after it ends, with everything that was said.",
              n: facts.not_kept_minutes,
            })}
          </li>
          <li>
            {t("privacy.tempIdle", {
              defaultValue: "If nobody ends it and nothing is said for {{n}} minutes, it is ended for you.",
              n: facts.not_kept_idle_minutes,
            })}
          </li>
          <li>{t("privacy.tempTranscript", "Until it is deleted, anyone in it can still save a transcript on their own device.")}</li>
        </ul>
        <Link className="hist-link" to="/conversation">
          {t("conversation.startNew", "Start a conversation")}
        </Link>
      </section>

      {offered && (
        <section className="priv-section" aria-labelledby={`${ids}signs`}>
          <h2 id={`${ids}signs`}>{t("privacy.signsTitle", "My sign recordings")}</h2>
          <p>{t("privacy.signsText", "Videos of you that you offered to the sign dictionary. You can say no to a use, or take a recording back, at any time.")}</p>
          <Link className="hist-link" to={`${SIGNS}/mine`}>
            {t("privacy.signsOpen", "See them and take them back")}
          </Link>
        </section>
      )}

      <section className="priv-section" aria-labelledby={`${ids}backup`}>
        <h2 id={`${ids}backup`}>{t("privacy.backupTitle", "Backups")}</h2>
        <p>
          {t("privacy.backupText", {
            defaultValue:
              "TalkMotion makes a backup copy every night and keeps each one for {{n}} days. Something you delete is gone from TalkMotion at once, and from the last backup that holds it within {{n}} days.",
            n: facts.backup_days,
          })}
        </p>
      </section>

      <section className="priv-section" aria-labelledby={`${ids}copy`}>
        <h2 id={`${ids}copy`}>{t("privacy.copyTitle", "A copy of my data")}</h2>
        <p>
          {t(
            "privacy.copyText",
            "One file with your account details, your settings, About me, your phrases, your Communication Pass, your voices, your sign practice, and your conversations with what was said in them, your titles and your notes. It is made when you ask and TalkMotion does not store the file."
          )}{" "}
          {confirmedFacts && t("privacy.copyFacts", "Your confirmed facts are in it too.")}
        </p>
        <p>{t("privacy.copyCare", "The file is saved on this device. Anyone who can open this device can read it.")}</p>
        <p>
          <strong>{t("privacy.copyNot", "Not in the copy:")}</strong>
        </p>
        <ul>
          {NOT_IN_THE_COPY.map(([key, words]) => (
            <li key={key}>{t(key, words)}</li>
          ))}
        </ul>
        <div className="priv-buttons">
          <Button size="large" icon={<DownloadOutlined aria-hidden />} loading={copying} onClick={copy}>
            {t("privacy.copyButton", "Download a copy of my data")}
          </Button>
        </div>
      </section>

      <section className="priv-section" aria-labelledby={`${ids}delete`}>
        <h2 id={`${ids}delete`}>{t("privacy.deleteTitle", "Delete my account")}</h2>
        <ul>
          <li>{t("privacy.deletePerson", "You ask here. A person at TalkMotion carries it out: it does not happen by itself.")}</li>
          <li>
            {t("privacy.deleteWhen", {
              defaultValue: "Our privacy policy says a request like this is answered within {{n}} days. No e-mail is sent about it.",
              n: facts.deletion_answer_days,
            })}
          </li>
          <li>{t("privacy.deleteMeanwhile", "Until it is done your account works as before, and you can take the request back here.")}</li>
        </ul>
        {facts.deletion_request ? (
          <>
            <p role="note">
              <strong>
                {t("privacy.deleteAsked", {
                  defaultValue: "You asked on {{when}}. It has not been carried out yet.",
                  when: new Date(facts.deletion_request.requested_at).toLocaleString(),
                })}
              </strong>
            </p>
            <div className="priv-buttons">
              <Button size="large" onClick={withdraw}>
                {t("privacy.deleteWithdraw", "Take back my request")}
              </Button>
            </div>
          </>
        ) : (
          <div className="priv-buttons">
            <AccessibleConfirm
              title={t("privacy.deleteConfirm", "Ask TalkMotion to delete your account?")}
              description={t(
                "privacy.deleteConfirmText",
                "A person at TalkMotion will delete your account and what belongs to it. You can take the request back until then."
              )}
              okText={t("privacy.deleteConfirmOk", "Ask to delete it")}
              okButtonProps={{ danger: true }}
              onConfirm={ask}
            >
              <Button size="large" danger icon={<DeleteOutlined aria-hidden />}>
                {t("privacy.deleteButton", "Ask to delete my account")}
              </Button>
            </AccessibleConfirm>
          </div>
        )}
      </section>
    </div>
  );
}
