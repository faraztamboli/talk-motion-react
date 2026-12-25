import { useCallback, useEffect, useRef, useState } from "react";
import { deletePass, getPass, savePass } from "./api";
import { clearPassCache, readPassCache, writePassCache } from "./passCache";
import { cleanCard, emptyCard } from "./passText";

const START = { card: null, saved: false, updatedAt: null, error: null, refused: false, fromDevice: false };

/** The server could not be reached, or failed: not "you may not" and not "there is no such page". */
const unreachable = (err) => !err?.status || err.status >= 500;

/**
 * The signed-in person's Communication Pass.
 *
 * The card as last loaded is kept on this device and shown when the server cannot be reached
 * (`fromDevice`), so a card can be held up without a connection. A refusal (signed out, not
 * allowed) never shows the kept copy.
 *
 * @param {object} options
 * @param {boolean} options.enabled  false asks for nothing (flag off, or nobody signed in)
 * @param {string|null} options.user the account id when it is known
 */
export default function usePass({ enabled = true, user = null }) {
  const [state, setState] = useState(START);
  const latest = useRef(0);
  const asked = useRef(null);

  const reload = useCallback(() => {
    const request = ++latest.current;
    setState((was) => ({ ...was, error: null, refused: false }));
    return getPass()
      .then((res) => {
        if (request !== latest.current) return;
        const card = cleanCard(res?.card);
        const saved = Boolean(res?.saved);
        if (saved) writePassCache({ user, card, updatedAt: res.updated_at });
        else clearPassCache();
        setState({ card, saved, updatedAt: res?.updated_at || null, error: null, refused: false, fromDevice: false });
      })
      .catch((err) => {
        if (request !== latest.current) return;
        // The server answered, and the answer was no (R51-W4): that is not a connection problem.
        const refused = !unreachable(err);
        const kept = refused ? null : readPassCache({ user });
        setState((was) => {
          // What is on the screen stays when it came from the server.
          if (was.card && !was.fromDevice) return { ...was, error: err.message, refused };
          return kept
            ? { card: cleanCard(kept.card), saved: true, updatedAt: kept.updatedAt, error: err.message, refused, fromDevice: true }
            : { ...START, error: err.message, refused };
        });
      });
  }, [user]);

  useEffect(() => {
    const who = enabled ? `on|${user || ""}` : "off";
    if (asked.current === who) return;
    // One person's card must not stay on the screen for the next.
    if (asked.current && asked.current !== who) setState(START);
    asked.current = who;
    if (enabled) reload();
    else latest.current += 1;
  }, [enabled, user, reload]);

  /** Stores the whole card. Throws when it could not be stored: the caller keeps what was typed. */
  const save = useCallback(
    async (card) => {
      const res = await savePass(cleanCard(card));
      latest.current += 1;
      const next = cleanCard(res?.card);
      const saved = Boolean(res?.saved);
      if (saved) writePassCache({ user, card: next, updatedAt: res.updated_at });
      else clearPassCache();
      setState({ card: next, saved, updatedAt: res?.updated_at || null, error: null, refused: false, fromDevice: false });
      return saved;
    },
    [user]
  );

  const remove = useCallback(async () => {
    await deletePass();
    latest.current += 1;
    clearPassCache();
    setState({ card: emptyCard(), saved: false, updatedAt: null, error: null, refused: false, fromDevice: false });
  }, []);

  return {
    card: state.card || emptyCard(),
    saved: state.saved,
    updatedAt: state.updatedAt,
    loading: enabled && state.card === null && !state.error,
    error: state.error,
    refused: state.refused,
    fromDevice: state.fromDevice,
    reload,
    save,
    remove,
  };
}