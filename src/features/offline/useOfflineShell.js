import { useEffect } from "react";
import { useSelector } from "react-redux";
import { useFlag } from "../../hooks/useFlag";
import { startOfflineShell, stopOfflineShell } from "./shell";
import useKeptWordsCleanup from "./useKeptWordsCleanup";

/**
 * When a try to keep the files did not work (the connection dropped in the middle, or the site
 * was being updated), it is tried again after each of these, and whenever the connection comes
 * back: a person should not have to open the app again for it (REVIEW-R68, R68-W2).
 */
export const RETRY_MS = [30000, 120000, 600000];

// One after the other: a start still on its way must not register the worker after a stop.
let turn = Promise.resolve();
const inTurn = (step) => {
  turn = turn.then(step, step);
  return turn;
};

/** Keeps trying until the files are kept. Returns a function that stops trying. */
export function keepOfflineShell(start = startOfflineShell) {
  let over = false;
  let tries = 0;
  let timer = null;
  let kept = false;
  const attempt = async () => {
    clearTimeout(timer);
    if (over || kept) return;
    const result = await inTurn(() => (over || kept ? null : start()));
    if (over || kept || !result) return;
    kept = Boolean(result.ok);
    if (kept || result.reason === "unsupported" || tries >= RETRY_MS.length) return;
    clearTimeout(timer);
    timer = setTimeout(attempt, RETRY_MS[tries]);
    tries += 1;
  };
  const connected = () => {
    tries = 0;
    attempt();
  };
  window.addEventListener("online", connected);
  attempt();
  return () => {
    over = true;
    clearTimeout(timer);
    window.removeEventListener("online", connected);
  };
}

/**
 * Mount once (App). With the flag offline_mode the service worker is registered and given this
 * build's files to keep; without it, whatever an earlier visit installed is removed, but only
 * once the answer is known: not while the account is still being asked, and not when the server
 * could not be reached (then the flag is not known to be off, and removing the kept files would
 * take away the very thing they are for). The words a conversation keeps in this tab are cleaned up
 * from here too, on every page (useKeptWordsCleanup.js).
 */
export default function useOfflineShell() {
  useKeptWordsCleanup();
  const on = useFlag("offline_mode");
  const status = useSelector((state) => state.apiAuth?.status);
  useEffect(() => {
    if (on) return keepOfflineShell();
    if (status === "authenticated" || status === "unavailable") inTurn(() => stopOfflineShell());
    return undefined;
  }, [on, status]);
}
