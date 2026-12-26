import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Alert, Button, Card, Input, Skeleton, Tag } from "antd";
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  MessageOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../../components/accessibility/AccessibleConfirm";
import { notices } from "../../../components/accessibility/notices";
import { deleteConversations, downloadTranscript, listHistory, setConversationMark } from "../api";
import { forgetEndedSituations } from "../presets";
import "../conversation.css";
import "../history.css";

export const TITLE_MAX = 120;
export const NOTE_MAX = 2000;
const PAGE = 20;

function minutesBetween(a, b) {
  if (!a || !b) return null;
  return Math.max(1, Math.round((new Date(b) - new Date(a)) / 60000));
}

/** The first moment of a day chosen in a date box ("2026-12-25"), in this device's time zone. */
export function dayStart(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!m) return null;
  const at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(at.getTime()) ? null : at;
}

/** The first moment of the day after: "to 25 December" includes all of the 25th. */
export function dayAfter(value) {
  const at = dayStart(value);
  if (!at) return null;
  at.setDate(at.getDate() + 1);
  return at;
}

/** The names of the other people in a conversation, for the person (`meId`) reading their own list. */
export function otherPeople(conversation, meId) {
  const names = (conversation.participants || [])
    .filter((p) => !meId || p.user_id !== meId)
    .map((p) => p.display_name)
    .filter(Boolean);
  if (names.length) return names;
  return conversation.settings?.partner_label ? [conversation.settings.partner_label] : [];
}

/**
 * /conversation/history with the flag history_privacy (Deaf-first WP13): the person's own list of
 * conversations. Search, dates and bookmarks narrow it; each conversation can have the person's
 * own title and note, which nobody else in the conversation sees; several can be deleted at once.
 *
 * What "delete" does is said before it is done: a conversation the person started is deleted for
 * everyone in it; one someone else started is only taken out of this person's list.
 */
export default function HistoryList() {
  const { t } = useTranslation();
  const ids = useId();
  const meId = useSelector((state) => state.apiAuth?.user?.id);
  const [draft, setDraft] = useState({ q: "", from: "", to: "", bookmarked: false });
  const [applied, setApplied] = useState({ q: "", from: "", to: "", bookmarked: false });
  const [items, setItems] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [editing, setEditing] = useState(null); // { id, title, note, saving }
  const [said, setSaid] = useState("");
  const [tooShort, setTooShort] = useState(false); // a search for one letter was asked for
  // How long a backup is kept, as the server says it with the list (the same number the privacy
  // page shows). Until it is known, and from a server that does not say, no number is given:
  // none is made up here (R63-W1).
  const [backupDays, setBackupDays] = useState(null);
  const statusLine = useRef(null);
  const request = useRef(0);
  const outcome = useRef(""); // what a delete just did, for the status line
  const listed = useRef({ items: null, cursor: null });
  listed.current = { items, cursor };

  const filtered = Boolean(applied.q.trim().length >= 2 || applied.from || applied.to || applied.bookmarked);


  const load = useCallback(
    (filters, after = null) => {
      const mine = ++request.current;
      setBusy(true);
      setError(null);
      listHistory({
        q: filters.q,
        from: dayStart(filters.from),
        before: dayAfter(filters.to),
        bookmarked: filters.bookmarked,
        cursor: after,
        limit: PAGE,
      })
        .then((page) => {
          if (mine !== request.current) return; // a newer search has started
          forgetEndedSituations(page.items.map((item) => item.conversation));
          setItems((before) => (after ? [...(before || []), ...page.items] : page.items));
          setCursor(page.next_cursor || null);
          if (!after) setSelected(new Set());
          const days = page.backup_days;
          setBackupDays(Number.isInteger(days) && days > 0 ? days : null);
        })
        .catch((err) => {
          if (mine === request.current) setError(err.message);
        })
        .finally(() => {
          if (mine === request.current) setBusy(false);
        });
    },
    []
  );

  useEffect(() => {
    load(applied);
  }, [applied, load]);

  // Said for a screen reader, and shown: how many there are after a search or a page.
  // After a delete the outcome comes first ("2 deleted."), then how many are left: one sentence
  // must not replace the other before it was read.
  useEffect(() => {
    if (!items || busy) return;
    const done = outcome.current;
    outcome.current = "";
    let count;
    if (items.length === 0) count = filtered ? t("history.noneMatch", "No conversation matches.") : "";
    else if (cursor) count = t("history.countMore", { defaultValue: "Showing {{n}} conversations. There are more.", n: items.length });
    else if (items.length === 1) count = t("history.countOne", "Showing 1 conversation.");
    else count = t("history.count", { defaultValue: "Showing {{n}} conversations.", n: items.length });
    setSaid([done, count].filter(Boolean).join(" "));
  }, [items, cursor, busy, filtered, t]);

  const search = (event) => {
    event?.preventDefault();
    // One letter is not searched for (the server asks for two). Before, the list then showed
    // everything without a word about it (R63-N1); now it says so and changes nothing.
    if (draft.q.trim().length === 1) {
      setTooShort(true);
      return;
    }
    setTooShort(false);
    setApplied({ ...draft });
  };
  const clear = () => {
    const empty = { q: "", from: "", to: "", bookmarked: false };
    setTooShort(false);
    setDraft(empty);
    setApplied(empty);
  };

  const titleOf = useCallback(
    (item) => {
      if (item.mine.title) return item.mine.title;
      const people = otherPeople(item.conversation, meId);
      return people.length
        ? t("history.withPeople", { defaultValue: "With {{names}}", names: people.join(", ") })
        : t("history.untitled", "Conversation");
    },
    [t, meId]
  );
  const when = (item) => new Date(item.conversation.started_at).toLocaleString();

  const replaceMark = (id, mine) =>
    setItems((rows) => rows.map((row) => (row.conversation.id === id ? { ...row, mine } : row)));

  const toggleBookmark = async (item) => {
    try {
      const mine = await setConversationMark(item.conversation.id, { bookmarked: !item.mine.bookmarked });
      replaceMark(item.conversation.id, mine);
      notices.success(
        mine.bookmarked ? t("history.bookmarkedDone", "Bookmarked") : t("history.bookmarkRemoved", "Bookmark removed")
      );
    } catch (err) {
      notices.error(err.message);
    }
  };

  const saveMark = async () => {
    const now = editing;
    setEditing({ ...now, saving: true });
    try {
      const mine = await setConversationMark(now.id, { title: now.title, note: now.note });
      replaceMark(now.id, mine);
      setEditing(null);
      notices.success(t("history.markSaved", "Saved. Only you see your title and note."));
    } catch (err) {
      setEditing({ ...now, saving: false });
      notices.error(err.message);
    }
  };

  const save = async (item) => {
    try {
      await downloadTranscript(item.conversation.id, { startedAt: item.conversation.started_at });
    } catch (err) {
      notices.error(err.message);
    }
  };

  const remove = async (wanted) => {
    try {
      const out = await deleteConversations(wanted);
      const gone = new Set([...out.deleted, ...out.removed_from_list, ...out.not_found]);
      const parts = [];
      if (out.deleted.length) parts.push(t("history.deletedN", { defaultValue: "{{n}} deleted.", n: out.deleted.length }));
      if (out.removed_from_list.length)
        parts.push(t("history.unlistedN", { defaultValue: "{{n}} removed from your list.", n: out.removed_from_list.length }));
      if (out.not_found.length)
        parts.push(t("history.notFoundN", { defaultValue: "{{n}} could not be found.", n: out.not_found.length }));
      const message = parts.join(" ");
      outcome.current = message;
      const left = (listed.current.items || []).filter((row) => !gone.has(row.conversation.id));
      setItems((rows) => rows.filter((row) => !gone.has(row.conversation.id)));
      setSelected((before) => new Set([...before].filter((id) => !gone.has(id))));
      notices.success(message);
      // Everything that was shown is gone and the server has more: ask for the list again.
      // Before, the page then said "No conversations yet." with no way to the rest (R63-W2).
      if (left.length === 0 && listed.current.cursor) load(applied);
    } catch (err) {
      notices.error(err.message);
    }
  };

  const chosen = useMemo(() => (items || []).filter((item) => selected.has(item.conversation.id)), [items, selected]);
  const chosenMine = chosen.filter((item) => item.is_owner).length;
  const chosenOthers = chosen.length - chosenMine;
  const allChosen = Boolean(items && items.length > 0 && chosen.length === items.length);
  const toggle = (id) =>
    setSelected((before) => {
      const next = new Set(before);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(items.map((item) => item.conversation.id)));

  const whatDeleteDoes = (mine, others) =>
    [
      mine > 0 &&
        t("history.deleteMine", {
          defaultValue: "{{n}} you started: deleted for everyone in them, with everything that was said.",
          n: mine,
        }),
      others > 0 &&
        t("history.deleteOthers", {
          defaultValue: "{{n}} someone else started: only taken out of your list. They stay for the other people.",
          n: others,
        }),
      backupDays
        ? t("history.deleteBackups", { defaultValue: "Copies in our nightly backups are gone within {{n}} days.", n: backupDays })
        : t("history.deleteBackupsLater", "Copies in our nightly backups are gone later: Privacy and my data says when."),
    ]
      .filter(Boolean)
      .join(" ");

  const foundIn = (match) => {
    const names = {
      title: t("history.inTitle", "the title"),
      note: t("history.inNote", "your note"),
      people: t("history.inPeople", "the people"),
      words: t("history.inWords", "what was said"),
    };
    return match.found_in.map((key) => names[key] || key).join(", ");
  };

  return (
    <div className="conv-root hist-root" style={{ height: "auto" }}>
      <Card
        title={
          <h1 className="tm-card-title">
            <MessageOutlined aria-hidden /> {t("conversation.history", "My conversations")}
          </h1>
        }
        extra={
          <Link className="hist-link" to="/conversation">
            {t("conversation.startNew", "Start a conversation")}
          </Link>
        }
      >
        <p className="hist-help">
          {t(
            "history.help",
            "Your conversations are kept here for you. You can give each one your own title and a note: only you see them."
          )}{" "}
          <Link to="/me/privacy">{t("history.privacyLink", "How long they are kept, and a copy of your data")}</Link>
        </p>

        <form className="hist-search" role="search" aria-label={t("history.searchLabel", "Search your conversations")} onSubmit={search}>
          <div className="hist-field hist-field--wide">
            <label htmlFor={`${ids}q`}>{t("history.searchFor", "Search for")}</label>
            <Input
              id={`${ids}q`}
              size="large"
              value={draft.q}
              maxLength={100}
              onChange={(e) => {
                setTooShort(false);
                setDraft({ ...draft, q: e.target.value });
              }}
              aria-describedby={`${ids}qhelp`}
              aria-invalid={tooShort || undefined}
            />
            <span id={`${ids}qhelp`} className="hist-hint">
              {t("history.searchHint", "Two letters or more. Looks in your titles and notes, the people's names and what was said.")}
            </span>
          </div>
          <div className="hist-field">
            <label htmlFor={`${ids}from`}>{t("history.from", "From")}</label>
            <input id={`${ids}from`} className="hist-date" type="date" value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
          </div>
          <div className="hist-field">
            <label htmlFor={`${ids}to`}>{t("history.to", "To")}</label>
            <input id={`${ids}to`} className="hist-date" type="date" value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
          </div>
          <label className="hist-check hist-check--filter">
            <input type="checkbox" checked={draft.bookmarked} onChange={(e) => setDraft({ ...draft, bookmarked: e.target.checked })} />
            <span>{t("history.onlyBookmarked", "Bookmarked only")}</span>
          </label>
          <div className="hist-search__buttons">
            <Button type="primary" size="large" htmlType="submit" icon={<SearchOutlined aria-hidden />}>
              {t("history.search", "Search")}
            </Button>
            {(filtered || draft.q || draft.from || draft.to || draft.bookmarked) && (
              <Button size="large" onClick={clear}>
                {t("history.showAll", "Show all")}
              </Button>
            )}
          </div>
        </form>

        {/* Focus comes here after a delete: the button that asked is gone or switched off by
            then, and the next Tab should go on from this place, not from the top (R66-W2). */}
        <p className="hist-status" role="status" tabIndex={-1} ref={statusLine}>
          {tooShort ? t("history.tooShort", "Type two letters or more to search. Nothing was searched for.") : said}
        </p>

        {error && (
          <Alert
            type="error"
            showIcon
            message={t("history.loadFailed", "Your conversations could not be loaded.")}
            description={error}
            action={
              <Button onClick={() => load(applied)}>{t("history.tryAgain", "Try again")}</Button>
            }
          />
        )}
        {(!items || (items.length === 0 && (busy || cursor))) && !error && <Skeleton active />}

        {items && items.length === 0 && !error && !busy && !cursor && (
          <div className="hist-empty">
            {filtered ? (
              <>
                <p>{t("history.noneMatchLong", "No conversation matches what you asked for.")}</p>
                <Button onClick={clear}>{t("history.showAll", "Show all")}</Button>
              </>
            ) : (
              <>
                <p>{t("conversation.historyEmpty", "No conversations yet.")}</p>
                <Link className="hist-link" to="/conversation">
                  {t("conversation.startNew", "Start a conversation")}
                </Link>
              </>
            )}
          </div>
        )}

        {items && items.length > 0 && (
          <>
            <div className="hist-bulk">
              <label className="hist-check">
                <input type="checkbox" checked={allChosen} onChange={toggleAll} />
                <span>{t("history.selectAll", "Select all shown")}</span>
              </label>
              <AccessibleConfirm
                title={t("history.deleteSelectedAsk", { defaultValue: "Delete {{n}} selected?", n: chosen.length })}
                description={whatDeleteDoes(chosenMine, chosenOthers)}
                okText={t("conversation.delete", "Delete")}
                okButtonProps={{ danger: true }}
                onConfirm={() => remove(chosen.map((item) => item.conversation.id))}
                disabled={chosen.length === 0}
                focusAfter={() => statusLine.current}
              >
                <Button danger icon={<DeleteOutlined aria-hidden />} disabled={chosen.length === 0}>
                  {t("history.deleteSelected", { defaultValue: "Delete selected ({{n}})", n: chosen.length })}
                </Button>
              </AccessibleConfirm>
            </div>

            <ul className="hist-list">
              {items.map((item) => {
                const c = item.conversation;
                const title = titleOf(item);
                const minutes = minutesBetween(c.started_at, c.ended_at);
                const isPrivate = Boolean(c.settings?.private);
                const open = editing?.id === c.id;
                return (
                  <li key={c.id} className={`hist-item${selected.has(c.id) ? " hist-item--selected" : ""}`}>
                    <label className="hist-check hist-item__pick">
                      <input
                        type="checkbox"
                        checked={selected.has(c.id)}
                        onChange={() => toggle(c.id)}
                        aria-label={t("history.select", { defaultValue: "Select: {{title}}, {{when}}", title, when: when(item) })}
                      />
                    </label>
                    <div className="hist-item__body">
                      <h2 className="hist-item__title">
                        {item.mine.bookmarked && <StarFilled className="hist-star" aria-hidden />} {title}
                      </h2>
                      <p className="hist-item__meta">
                        <span>{when(item)}</span>
                        {minutes && <span>{t("conversation.minutes", { defaultValue: "{{n}} min", n: minutes })}</span>}
                        {item.mine.title && otherPeople(c, meId).length > 0 && (
                          <span>{t("history.withPeople", { defaultValue: "With {{names}}", names: otherPeople(c, meId).join(", ") })}</span>
                        )}
                      </p>
                      <p className="hist-item__tags">
                        {item.mine.bookmarked && <Tag>{t("history.bookmarkedTag", "Bookmarked")}</Tag>}
                        {c.status === "open" && <Tag color="green">{t("conversation.openTag", "Open")}</Tag>}
                        {!item.is_owner && <Tag>{t("history.notMineTag", "Started by someone else")}</Tag>}
                        {c.temporary && (
                          <Tag color="orange">
                            {c.delete_after
                              ? t("history.notKeptAt", {
                                  defaultValue: "Not kept: deleted at {{time}}",
                                  time: new Date(c.delete_after).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                                })
                              : t("history.notKept", "Not kept: deleted after it ends")}
                          </Tag>
                        )}
                        {isPrivate && <Tag color="blue">{t("conversation.privateTag", "Private mode")}</Tag>}
                        {c.words_deleted_at && <Tag>{t("conversation.wordsDeletedTag", "Words deleted")}</Tag>}
                      </p>
                      {item.mine.note && !open && (
                        <p className="hist-item__note">
                          <strong>{t("history.myNote", "My note:")}</strong> {item.mine.note}
                        </p>
                      )}
                      {item.match && (
                        <p className="hist-item__match">
                          {t("history.foundIn", { defaultValue: "Found in {{where}}.", where: foundIn(item.match) })}
                          {item.match.words && <q>{item.match.words}</q>}
                        </p>
                      )}

                      {open ? (
                        <form
                          className="hist-edit"
                          aria-label={t("history.editLabel", { defaultValue: "Your title and note for: {{title}}", title })}
                          onSubmit={(e) => {
                            e.preventDefault();
                            saveMark();
                          }}
                        >
                          <p className="hist-hint">{t("history.onlyYou", "Only you see these. The other people in the conversation do not.")}</p>
                          <label htmlFor={`${ids}t${c.id}`}>{t("history.titleField", "Title")}</label>
                          <Input
                            id={`${ids}t${c.id}`}
                            size="large"
                            autoFocus
                            maxLength={TITLE_MAX}
                            value={editing.title}
                            onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                          />
                          <label htmlFor={`${ids}n${c.id}`}>{t("history.noteField", "Note")}</label>
                          <Input.TextArea
                            id={`${ids}n${c.id}`}
                            rows={3}
                            maxLength={NOTE_MAX}
                            showCount
                            value={editing.note}
                            onChange={(e) => setEditing({ ...editing, note: e.target.value })}
                          />
                          <div className="hist-edit__buttons">
                            <Button type="primary" htmlType="submit" loading={Boolean(editing.saving)}>
                              {t("history.saveMark", "Save")}
                            </Button>
                            <Button onClick={() => setEditing(null)}>{t("history.cancel", "Cancel")}</Button>
                          </div>
                        </form>
                      ) : (
                        <div className="hist-item__actions">
                          {c.status === "open" && (
                            <Link className="hist-link" to={`/conversation/${c.id}`}>
                              {t("conversation.continue", "Continue")}
                            </Link>
                          )}
                          <Button
                            aria-pressed={item.mine.bookmarked}
                            icon={item.mine.bookmarked ? <StarFilled aria-hidden /> : <StarOutlined aria-hidden />}
                            onClick={() => toggleBookmark(item)}
                          >
                            {t("history.bookmark", "Bookmark")}
                          </Button>
                          {isPrivate ? (
                            <span className="hist-hint">
                              {t("history.privateNoNote", "Private mode: no title or note, because its words are deleted.")}
                            </span>
                          ) : (
                            <Button
                              icon={<EditOutlined aria-hidden />}
                              onClick={() => setEditing({ id: c.id, title: item.mine.title || "", note: item.mine.note || "" })}
                            >
                              {t("history.editMark", "Title and note")}
                            </Button>
                          )}
                          {!c.words_deleted_at && (
                            <Button icon={<DownloadOutlined aria-hidden />} onClick={() => save(item)}>
                              {t("conversation.download", "Save transcript")}
                            </Button>
                          )}
                          <AccessibleConfirm
                            title={
                              item.is_owner
                                ? t("conversation.deleteConfirm", "Delete this conversation and everything said in it?")
                                : t("history.unlistConfirm", "Take this conversation out of your list?")
                            }
                            description={whatDeleteDoes(item.is_owner ? 1 : 0, item.is_owner ? 0 : 1)}
                            okText={item.is_owner ? t("conversation.delete", "Delete") : t("history.unlist", "Remove from my list")}
                            okButtonProps={{ danger: true }}
                            onConfirm={() => remove([c.id])}
                            focusAfter={() => statusLine.current}
                          >
                            <Button danger icon={<DeleteOutlined aria-hidden />}>
                              {item.is_owner ? t("conversation.delete", "Delete") : t("history.unlist", "Remove from my list")}
                            </Button>
                          </AccessibleConfirm>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            {cursor && (
              <div className="hist-more">
                <Button size="large" loading={busy} onClick={() => load(applied, cursor)}>
                  {t("history.more", "Show more")}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
