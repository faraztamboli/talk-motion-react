import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Card, Input, Skeleton } from "antd";
import { CheckCircleOutlined, CheckOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { addFact, changeFact, confirmFact, listFacts, removeFact } from "./api";
import "./speakingForMe.css";

/** What each kind of fact is called, and one sentence of that kind as an example. */
export const FACT_KINDS = {
  name: ["My name", "My name is Sam Lee."],
  birth_date: ["My date of birth", "I was born on 4 March 1990."],
  address: ["My address", "I live at 12 Oak Street."],
  phone: ["My phone number", "My number is 555 0100. Please text, do not call."],
  emergency_contact: ["Emergency contact", "My emergency contact is my sister, Ana Lee."],
  allergy: ["Allergies", "I am allergic to latex."],
  medicine: ["Medicines I take", "I take metformin twice a day."],
  condition: ["Health conditions", "I have asthma."],
  communication: ["How to communicate with me", "I am Deaf. Please write things down for me."],
};

function useKindWords() {
  const { t } = useTranslation();
  return useCallback(
    // A kind this page does not know (a newer server) shows under its own name.
    (kind) => ({
      label: FACT_KINDS[kind] ? t(`facts.kind.${kind}`, FACT_KINDS[kind][0]) : String(kind).replace(/_/g, " "),
      example: FACT_KINDS[kind] ? t(`facts.example.${kind}`, FACT_KINDS[kind][1]) : "",
    }),
    [t]
  );
}

/** What went wrong, in words. The server's own message is used when it gave one. */
function useReason() {
  const { t } = useTranslation();
  return useCallback(
    (err) => {
      if (!err?.status) {
        return t("facts.noAnswer", "TalkMotion did not answer, so this may not be saved. Check your connection and try again.");
      }
      if (err.status === 404) return t("facts.gone", "This fact is no longer there. The list has been read again.");
      if (err.status === 409) return t("facts.changed", "This fact was changed on another device. Read it again before you say it is right.");
      return err.message;
    },
    [t]
  );
}

/** The kind and the words, for a new fact and for changing one. What was typed stays when saving fails. */
function FactForm({ kinds, maxChars, start, saveLabel, saveIcon, onSave, onCancel }) {
  const { t } = useTranslation();
  const words = useKindWords();
  const reason = useReason();
  const ids = useId();
  const [kind, setKind] = useState(start?.kind || kinds[0]);
  const [text, setText] = useState(start?.text || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const save = async (event) => {
    event.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSave({ kind, text: text.trim() });
      if (!start) setText("");
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="sfm-edit" onSubmit={save}>
      <label>
        {t("facts.about", "What it is about")}
        <select className="sfm-select" value={kind} onChange={(e) => setKind(e.target.value)}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {words(k).label}
            </option>
          ))}
        </select>
      </label>
      <label className="sfm-fact-words">
        {t("facts.words", "The words to say")}
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={maxChars}
          placeholder={words(kind).example && `${t("facts.forExample", "For example:")} ${words(kind).example}`}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${ids}error` : undefined}
          autoFocus={Boolean(start)}
        />
      </label>
      <Button type="primary" htmlType="submit" icon={saveIcon} loading={busy} disabled={!text.trim()}>
        {saveLabel}
      </Button>
      {onCancel && <Button onClick={onCancel}>{t("speaking.cancel", "Cancel")}</Button>}
      {error && (
        <p id={`${ids}error`} role="alert" className="sfm-fact-error">
          {error}
        </p>
      )}
    </form>
  );
}

FactForm.propTypes = {
  kinds: PropTypes.arrayOf(PropTypes.string).isRequired,
  maxChars: PropTypes.number.isRequired,
  start: PropTypes.shape({ kind: PropTypes.string, text: PropTypes.string }),
  saveLabel: PropTypes.node.isRequired,
  saveIcon: PropTypes.node,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func,
};

const day = (iso) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

/**
 * Facts about me (Deaf-first AI-15, flag confirmed_facts): short sentences the person wrote and
 * said are right. In a conversation they are offered word for word, and nothing else is offered
 * as a fact about the person. Saving a fact confirms it; "Still right" confirms it again.
 */
export default function FactsCard() {
  const { t } = useTranslation();
  const words = useKindWords();
  const reason = useReason();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(null);
  const [editing, setEditing] = useState(null); // the id of the fact being changed
  const [busy, setBusy] = useState(null); // the id of the fact being confirmed
  const [problem, setProblem] = useState(null);
  const [said, setSaid] = useState("");
  const titleRef = useRef(null);
  const focusNext = useRef(null);

  const load = useCallback(async () => {
    try {
      setData(await listFacts());
      setFailed(null);
    } catch (err) {
      setFailed(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // The form goes away after saving or cancelling: the focus goes back to the button that opened it.
  useEffect(() => {
    if (editing || !focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  }, [editing]);

  const put = (fact) => setData((d) => ({ ...d, items: d.items.map((f) => (f.id === fact.id ? fact : f)) }));
  const close = (fact) => {
    focusNext.current = `fact-change-${fact.id}`;
    setEditing(null);
  };

  /** Confirming and removing: when the fact was changed or removed elsewhere, the list is read again. */
  const run = async (work) => {
    setProblem(null);
    setSaid("");
    try {
      await work();
    } catch (err) {
      setProblem(reason(err));
      if (err.status === 404 || err.status === 409) await load();
    }
  };

  const confirm = async (fact) => {
    setBusy(fact.id);
    await run(async () => {
      put(await confirmFact(fact.id, fact.text));
      setSaid(t("facts.confirmedNow", "Confirmed today."));
    });
    setBusy(null);
  };

  const remove = (fact) =>
    run(async () => {
      await removeFact(fact.id);
      setData((d) => ({ ...d, items: d.items.filter((f) => f.id !== fact.id) }));
      setSaid(t("facts.removed", "Removed."));
    });

  const add = async (body) => {
    setSaid("");
    const fact = await addFact(body);
    setData((d) => ({ ...d, items: [...d.items, fact] }));
    setSaid(t("facts.saved", "Saved and confirmed today."));
  };

  const change = async (fact, body) => {
    setSaid("");
    setProblem(null);
    try {
      put(await changeFact(fact.id, body));
    } catch (err) {
      if (err.status !== 404) throw err; // the form says why and keeps what was typed
      setProblem(reason(err));
      setEditing(null);
      await load();
      titleRef.current?.focus();
      return;
    }
    setSaid(t("facts.saved", "Saved and confirmed today."));
    close(fact);
  };

  return (
    <Card
      title={
        <h2 className="sfm-card-title" ref={titleRef} tabIndex={-1}>
          <CheckCircleOutlined aria-hidden /> {t("facts.title", "Facts about me")}
        </h2>
      }
    >
      <p className="sfm-fact-help">
        {t(
          "facts.help",
          "Short sentences you have checked, like your name or an allergy. When someone asks you about one of them in English, it is offered as a reply, exactly as you wrote it. Nothing is said until you choose it."
        )}
      </p>
      <p className="sfm-fact-help">
        {t(
          "facts.privacy",
          "This list is not sent to the outside service that writes suggestions. When you say a fact in a conversation, it becomes part of that conversation, like everything else you say there. Facts are not offered in private mode, or when you are asked to agree to something."
        )}
      </p>
      {failed && (
        <Alert
          type="warning"
          showIcon
          message={t("facts.loadFailed", "Your facts could not be loaded.")}
          action={<Button onClick={load}>{t("history.tryAgain", "Try again")}</Button>}
        />
      )}
      {!data && !failed && <Skeleton active />}
      {problem && (
        <p role="alert" className="sfm-fact-error">
          {problem}
        </p>
      )}
      <p className="sfm-fact-said" role="status">
        {said}
      </p>
      {data && (
        <>
          {data.items.length === 0 && <p>{t("facts.none", "You have no facts yet.")}</p>}
          <ul className="sfm-facts" aria-label={t("facts.title", "Facts about me")}>
            {data.items.map((fact) => {
              const named = (what) => `${what}: ${fact.text}`;
              if (editing === fact.id) {
                return (
                  <li key={fact.id}>
                    <FactForm
                      kinds={data.kinds}
                      maxChars={data.max_chars}
                      start={fact}
                      saveLabel={t("facts.saveRight", "Save, this is right")}
                      onSave={(body) => change(fact, body)}
                      onCancel={() => close(fact)}
                    />
                  </li>
                );
              }
              return (
                <li key={fact.id} className="sfm-manage-row">
                  <span className="sfm-manage-row__text">
                    <span className="sfm-fact-kind">{words(fact.kind).label}</span>
                    <strong className="sfm-fact-text">{fact.text}</strong>
                    <span className={fact.stale ? "sfm-fact-day sfm-fact-day--old" : "sfm-fact-day"}>
                      {fact.stale
                        ? t("facts.oldOn", { defaultValue: "Is this still right? You last confirmed it on {{day}}.", day: day(fact.confirmed_at) })
                        : t("facts.confirmedOn", { defaultValue: "You confirmed this on {{day}}.", day: day(fact.confirmed_at) })}
                    </span>
                  </span>
                  <span className="sfm-manage-row__actions">
                    <Button
                      type={fact.stale ? "primary" : "default"}
                      icon={<CheckOutlined aria-hidden />}
                      loading={busy === fact.id}
                      onClick={() => confirm(fact)}
                      aria-label={named(t("facts.stillRight", "Still right"))}
                    >
                      {t("facts.stillRight", "Still right")}
                    </Button>
                    <Button
                      id={`fact-change-${fact.id}`}
                      icon={<EditOutlined aria-hidden />}
                      onClick={() => setEditing(fact.id)}
                      aria-label={named(t("facts.change", "Change"))}
                    >
                      {t("facts.change", "Change")}
                    </Button>
                    <AccessibleConfirm
                      title={t("facts.removeAsk", "Remove this fact?")}
                      description={fact.text}
                      okText={t("speaking.remove", "Remove")}
                      onConfirm={() => remove(fact)}
                      focusAfter={() => titleRef.current}
                    >
                      <Button danger icon={<DeleteOutlined aria-hidden />} aria-label={named(t("speaking.remove", "Remove"))}>
                        {t("speaking.remove", "Remove")}
                      </Button>
                    </AccessibleConfirm>
                  </span>
                </li>
              );
            })}
          </ul>
          {data.items.length < data.max_facts ? (
            <>
              <h3 className="sfm-fact-add">{t("facts.addTitle", "Add a fact")}</h3>
              <FactForm
                kinds={data.kinds}
                maxChars={data.max_chars}
                saveLabel={t("facts.add", "Add, this is right")}
                saveIcon={<PlusOutlined aria-hidden />}
                onSave={add}
              />
            </>
          ) : (
            <p>
              {t("facts.full", { defaultValue: "You have {{n}} facts, the most there is room for. Remove one to add another.", n: data.max_facts })}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
