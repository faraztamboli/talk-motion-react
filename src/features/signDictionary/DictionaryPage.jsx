import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Input, Skeleton } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { addEntry, searchWords } from "./api";
import LibraryVideos from "./LibraryVideos";
import { HERE, useReason } from "./words";
import "./signDictionary.css";

const EMPTY = { word: "", meaning: "", variant: "", region: "" };

/** A word, a meaning of it and a way to sign that. For sign reviewers and platform admins. */
function AddEntry({ onAdded }) {
  const { t } = useTranslation();
  const reason = useReason();
  const [entry, setEntry] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fields = [
    ["word", t("signs.add.word", "Word"), 80],
    ["meaning", t("signs.add.meaning", "What it means here"), 200],
    ["variant", t("signs.add.variant", "Name of this way to sign it"), 80],
    ["region", t("signs.add.region", "Region, if it belongs to one"), 80],
  ];
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const word = await addEntry(entry);
      setEntry(EMPTY);
      onAdded(word);
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="signs-box">
      <summary>{t("signs.add.title", "Add a word, a meaning or another way to sign it")}</summary>
      <form onSubmit={save}>
        {fields.map(([key, label, most]) => (
          <label key={key} className="signs-field">
            {label}
            <Input value={entry[key]} maxLength={most} onChange={(e) => setEntry({ ...entry, [key]: e.target.value })} />
          </label>
        ))}
        {error && (
          <p role="alert" className="signs-error">
            {error}
          </p>
        )}
        <Button
          type="primary"
          htmlType="submit"
          loading={busy}
          disabled={!entry.word.trim() || !entry.meaning.trim() || !entry.variant.trim()}
        >
          {t("signs.add.save", "Add")}
        </Button>
      </form>
    </details>
  );
}

AddEntry.propTypes = { onAdded: PropTypes.func.isRequired };

/** /learn/dictionary: find a sign. Only recordings a sign reviewer has checked count as the dictionary's. */
export default function DictionaryPage() {
  const { t } = useTranslation();
  const reason = useReason();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const [typed, setTyped] = useState(q);
  const [found, setFound] = useState(null); // { q, items, total, may_edit, may_review }
  const [error, setError] = useState(null);
  const [added, setAdded] = useState(null);
  const asked = useRef(0);

  const load = useCallback(
    async (text, offset = 0) => {
      asked.current += 1;
      const mine = asked.current; // an older answer never replaces a newer one
      setError(null);
      try {
        const page = await searchWords(text, offset);
        if (mine !== asked.current) return;
        setFound((before) => ({ ...page, q: text, items: offset ? [...before.items, ...page.items] : page.items }));
      } catch (err) {
        if (mine === asked.current) setError(reason(err));
      }
    },
    [reason]
  );
  useEffect(() => {
    setTyped(q);
    load(q);
  }, [q, load]);

  const howMany = (n) => {
    if (n === 0) return t("signs.noneChecked", "No checked recording yet");
    if (n === 1) return t("signs.oneChecked", "1 checked recording");
    return t("signs.someChecked", { defaultValue: "{{n}} checked recordings", n });
  };
  const result = () => {
    if (found.total === 1) return t("signs.oneWord", "1 word");
    if (found.total > 1) return t("signs.manyWords", { defaultValue: "{{n}} words", n: found.total });
    if (found.q) return t("signs.nothing", { defaultValue: "“{{q}}” is not in the dictionary yet.", q: found.q });
    return t("signs.empty", "The dictionary has no words yet.");
  };

  return (
    <div className="signs-page">
      <h1>{t("signs.title", "Sign dictionary")}</h1>
      <p>
        {t(
          "signs.intro",
          "Find a word, its meanings, and how each is signed in American Sign Language. A word can have more than one sign: signs differ between regions and between people. Recordings shown as checked were checked by a sign reviewer."
        )}
      </p>
      <form
        role="search"
        className="signs-search"
        onSubmit={(e) => {
          e.preventDefault();
          const text = typed.trim();
          if (text === q) load(q);
          else setParams(text ? { q: text } : {});
        }}
      >
        <label htmlFor="signs-q">{t("signs.search", "Word or meaning")}</label>
        <Input id="signs-q" value={typed} maxLength={80} onChange={(e) => setTyped(e.target.value)} />
        <Button type="primary" htmlType="submit" icon={<SearchOutlined aria-hidden />}>
          {t("signs.find", "Find")}
        </Button>
      </form>
      {error && (
        <Alert type="warning" showIcon message={error} action={<Button onClick={() => load(q)}>{t("signs.again", "Try again")}</Button>} />
      )}
      {!found && !error && <Skeleton active />}
      {found && (
        <>
          <p role="status">{result()}</p>
          <ul className="signs-words">
            {found.items.map((w) => (
              <li key={w.id}>
                <Link to={`${HERE}/${w.id}`}>{w.word}</Link>
                <span>{w.meanings.join("; ")}</span>
                <span>{howMany(w.recordings)}</span>
              </li>
            ))}
          </ul>
          {found.items.length < found.total && (
            <Button onClick={() => load(found.q, found.items.length)}>{t("signs.more", "Show more words")}</Button>
          )}
          {found.total === 0 && found.q && <LibraryVideos word={found.q} />}
          <p className="signs-links">
            <Link to={`${HERE}/mine`}>{t("signs.mine.title", "My sign recordings")}</Link>
            {found.may_edit && <Link to={`${HERE}/check`}>{t("signs.check.title", "Check sign recordings")}</Link>}
          </p>
          {found.may_edit && (
            <AddEntry
              onAdded={(word) => {
                setAdded(word);
                load(q);
              }}
            />
          )}
          <p role="status">
            {added && (
              <>
                {t("signs.add.done", "Added:")} <Link to={`${HERE}/${added.id}`}>{added.word}</Link>
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
}
