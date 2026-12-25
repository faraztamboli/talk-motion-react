import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Alert, Button, Card, Input, List, Skeleton, Typography } from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeInvisibleOutlined,
  PlusOutlined,
  SoundOutlined,
  StarFilled,
  StarOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { notices } from "../../components/accessibility/notices";
import {
  addPhrase,
  editPhrase,
  orderPhrases,
  removePhrase,
  renameSet,
  restorePhrases,
  setFavourite,
  usualOrder,
} from "./api";
import useQuickPhrases, { SET_LABELS, categoryKey, groupPhrases } from "./useQuickPhrases";
import "./speakingForMe.css";

const MAX_CATEGORY = 32;

/** The name a set shows: a built-in set's label, or the name the person gave it. */
const setLabel = (key) => SET_LABELS[key] || key;

/** One phrase with its buttons: favourite, move up, move down, and edit and delete (one's own) or hide (built-in). */
function ManagedPhrase({ phrase, place, count, categories, onMove, onChanged }) {
  const { t } = useTranslation();
  const listId = useId();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(phrase.text);
  const [category, setCategory] = useState(setLabel(phrase.phrase_set));
  const first = place === 0;
  const last = place === count - 1;

  const run = async (work) => {
    try {
      await work();
      await onChanged();
    } catch (err) {
      notices.error(err.message);
    }
  };
  const save = () =>
    run(async () => {
      await editPhrase(phrase.id, { text, phraseSet: categoryKey(category) || "mine" });
      setEditing(false);
    });

  if (editing) {
    return (
      <List.Item>
        <div className="sfm-edit">
          <label>
            {t("speaking.words", "Words")}
            <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} onPressEnter={save} autoFocus />
          </label>
          <label>
            {t("speaking.category", "Category")}
            <Input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              maxLength={MAX_CATEGORY}
              onPressEnter={save}
              list={listId}
            />
          </label>
          <datalist id={listId}>
            {categories.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <Button type="primary" onClick={save} disabled={!text.trim()}>{t("speaking.save", "Save")}</Button>
          <Button onClick={() => setEditing(false)}>{t("speaking.cancel", "Cancel")}</Button>
        </div>
      </List.Item>
    );
  }

  const named = (what) => `${what}: ${phrase.text}`;
  // At the top or the bottom the button stays where the focus can be, and says it cannot move:
  // a button that goes away under the focus drops the focus on the page.
  const move = (by, icon, name, edge) => (
    <Button
      type="text"
      icon={icon}
      aria-disabled={edge}
      className={edge ? "sfm-move--edge" : undefined}
      data-move={`${phrase.id}:${by}`}
      aria-label={named(name)}
      onClick={() => (edge ? null : onMove(phrase, by))}
    />
  );
  return (
    <List.Item>
      <div className="sfm-manage-row">
        <span className="sfm-manage-row__text">
          {phrase.label && <strong>{phrase.label}: </strong>}
          {phrase.text}
        </span>
        <span className="sfm-manage-row__actions">
          <Button
            type="text"
            icon={phrase.favourite ? <StarFilled aria-hidden /> : <StarOutlined aria-hidden />}
            aria-pressed={Boolean(phrase.favourite)}
            aria-label={named(t("speaking.favourite", "Favourite"))}
            onClick={() => run(() => setFavourite(phrase.id, !phrase.favourite))}
          />
          {move(-1, <ArrowUpOutlined aria-hidden />, t("speaking.moveUp", "Move up"), first)}
          {move(1, <ArrowDownOutlined aria-hidden />, t("speaking.moveDown", "Move down"), last)}
          {phrase.own ? (
            <>
              <Button type="text" icon={<EditOutlined aria-hidden />} onClick={() => setEditing(true)} aria-label={named(t("speaking.edit", "Edit"))} />
              <AccessibleConfirm title={t("speaking.deletePhrase", "Delete this phrase?")} onConfirm={() => run(() => removePhrase(phrase.id))}>
                <Button type="text" danger icon={<DeleteOutlined aria-hidden />} aria-label={named(t("speaking.delete", "Delete"))} />
              </AccessibleConfirm>
            </>
          ) : (
            <Button type="text" icon={<EyeInvisibleOutlined aria-hidden />} onClick={() => run(() => removePhrase(phrase.id))} aria-label={named(t("speaking.hide", "Hide"))}>
              {t("speaking.hide", "Hide")}
            </Button>
          )}
        </span>
      </div>
    </List.Item>
  );
}

/** A set's heading; a category of the person's own can be renamed. */
function SetHead({ group, onChanged }) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(group.label);
  const own = !SET_LABELS[group.key] && group.items.some((p) => p.own);

  const save = async () => {
    const next = categoryKey(name);
    if (!next || next === group.key) {
      setRenaming(false);
      return;
    }
    try {
      await renameSet(group.key, next);
      setRenaming(false);
      await onChanged();
    } catch (err) {
      notices.error(err.message);
    }
  };

  return (
    <div className="sfm-set-head">
      <Typography.Title level={2} className="tm-page-subtitle">{t(`speaking.set.${group.key}`, group.label)}</Typography.Title>
      {own && !renaming && (
        <Button
          size="small"
          onClick={() => {
            setName(group.label);
            setRenaming(true);
          }}
          aria-label={`${t("speaking.rename", "Rename")}: ${group.label}`}
        >
          {t("speaking.rename", "Rename")}
        </Button>
      )}
      {renaming && (
        <span className="sfm-row">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={MAX_CATEGORY}
            onPressEnter={save}
            autoFocus
            aria-label={t("speaking.categoryName", "Category name")}
          />
          <Button type="primary" onClick={save} disabled={!name.trim()}>{t("speaking.save", "Save")}</Button>
          <Button onClick={() => setRenaming(false)}>{t("speaking.cancel", "Cancel")}</Button>
        </span>
      )}
    </div>
  );
}

/**
 * My phrases with the larger board (Deaf-first WP9, flag phrase_board): add a phrase to a
 * category, mark favourites, put a set in your own order with buttons (no dragging), rename a
 * category of your own, hide built-in phrases, and go back to the usual order.
 */
export default function PhraseManager() {
  const { t } = useTranslation();
  const listId = useId();
  const { items, loading, error, reload } = useQuickPhrases({ signedIn: true, repair: true });
  const [text, setText] = useState("");
  const [category, setCategory] = useState("");
  const [adding, setAdding] = useState(false);
  const [said, setSaid] = useState("");
  const groups = useMemo(() => groupPhrases(items), [items]);
  const categories = useMemo(() => groups.map((g) => g.label), [groups]);
  const focusNext = useRef(null);

  // After a move the list is drawn again in the new order: the focus goes back to the button
  // that was pressed, wherever its phrase is now.
  useEffect(() => {
    if (!focusNext.current) return;
    const button = document.querySelector(`[data-move="${focusNext.current}"]`);
    focusNext.current = null;
    button?.focus?.();
  }, [items]);

  const act = async (work) => {
    try {
      await work();
      await reload();
    } catch (err) {
      notices.error(err.message);
    }
  };

  const add = async () => {
    if (!text.trim()) return;
    setAdding(true);
    await act(async () => {
      await addPhrase(text.trim(), categoryKey(category) || undefined);
      setText("");
    });
    setAdding(false);
  };

  const move = (group) => async (phrase, by) => {
    const ids = group.items.map((p) => p.id);
    const from = ids.indexOf(phrase.id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    focusNext.current = `${phrase.id}:${by}`;
    await act(() => orderPhrases(ids));
    setSaid(
      `${by < 0 ? t("speaking.movedUp", "Moved up.") : t("speaking.movedDown", "Moved down.")} ${t("speaking.nowPlace", "Now")} ${to + 1} ${t("speaking.of", "of")} ${ids.length}.`
    );
  };

  return (
    <Card
      title={<><SoundOutlined aria-hidden /> {t("speaking.phrasesTitle", "My phrases")}</>}
      extra={
        <span className="sfm-manage-row__actions">
          <Button type="link" onClick={() => act(usualOrder)}>{t("speaking.usualOrder", "Usual order")}</Button>
          <Button type="link" onClick={() => act(restorePhrases)}>{t("speaking.restore", "Show hidden phrases")}</Button>
        </span>
      }
    >
      <Typography.Paragraph type="secondary">
        {t(
          "speaking.boardHelp",
          "Things you say often. In a conversation, open Phrases and tap one to say it. Your favourites come first on the board. Use the arrows to put a set in your own order."
        )}{" "}
        <Link className="tm-text-link" to="/phrases">{t("speaking.openBoard", "Open the phrase board")}</Link>
      </Typography.Paragraph>
      <div className="sfm-edit" style={{ marginBottom: 16 }}>
        <label>
          {t("speaking.newPhraseLabel", "New phrase")}
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={200}
            onPressEnter={add}
            placeholder={t("speaking.newPhrase", "Type a phrase, for example: I need a few minutes to read this.")}
          />
        </label>
        <label>
          {t("speaking.categoryOptional", "Category (optional)")}
          <Input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            maxLength={MAX_CATEGORY}
            onPressEnter={add}
            list={listId}
            placeholder={t("speaking.categoryExample", "For example: Eating out")}
          />
        </label>
        <datalist id={listId}>
          {categories.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Button type="primary" icon={<PlusOutlined aria-hidden />} onClick={add} loading={adding} disabled={!text.trim()}>
          {t("speaking.add", "Add")}
        </Button>
      </div>
      <p className="tm-visually-hidden" role="status">{said}</p>
      {error && <Alert type="warning" showIcon message={error} />}
      {loading ? (
        <Skeleton active />
      ) : (
        groups.map((g) => (
          <div key={g.key}>
            <SetHead group={g} onChanged={reload} />
            <List
              size="small"
              dataSource={g.items}
              rowKey="id"
              renderItem={(p, i) => (
                <ManagedPhrase
                  phrase={p}
                  place={i}
                  count={g.items.length}
                  categories={categories}
                  onMove={move(g)}
                  onChanged={reload}
                />
              )}
            />
          </div>
        ))
      )}
    </Card>
  );
}
