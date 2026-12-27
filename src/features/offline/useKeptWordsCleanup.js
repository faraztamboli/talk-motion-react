import { useEffect } from "react";
import { getAccessToken, hasStoredSession } from "../../api/http";
import { decodeJwtPayload } from "../../api/remotepyLogin";
import { OWNER_KEY } from "../account/deviceOwner";
import { sweepKeptDraft } from "../conversation/draftStore";
import { accountOwner } from "../conversation/keptWords";
import { sweepUndelivered } from "../conversation/undeliveredStore";

export const SWEEP_EVERY_MS = 60 * 1000;

/** An owner; "nobody" when no sign-in is stored on this device; null when that cannot be told. */
const signedInNow = () => {
  const token = getAccessToken();
  if (!token) return hasStoredSession() ? null : "nobody";
  try {
    return accountOwner(decodeJwtPayload(token)?.sub);
  } catch {
    return null;
  }
};

/** Remove words this tab keeps that are too old, or an account's that is not signed in (conversation/keptWords.js). */
export function sweepKeptWords(account = signedInNow()) {
  sweepKeptDraft({ account });
  sweepUndelivered({ account });
}

/**
 * The end of what a tab keeps does not wait for somebody to open the conversation again. On every
 * page: when the app opens, once a minute, when the tab is looked at again (a phone stops the
 * timers of a page in the background), and when somebody signs out or another person signs in in
 * another tab, which this tab's own sign-out rules do not see. Whatever the flag is: with it off
 * there is nothing to find, or something from when it was on.
 */
export default function useKeptWordsCleanup() {
  useEffect(() => {
    const sweep = () => sweepKeptWords();
    const looked = () => document.visibilityState !== "hidden" && sweep();
    const elsewhere = (event) => {
      if (event.key !== OWNER_KEY && event.key !== null) return; // null: everything was cleared
      let api;
      try {
        api = JSON.parse(event.newValue || "null")?.api;
      } catch {
        // not readable: nobody in particular
      }
      sweepKeptWords(accountOwner(api) || "nobody");
    };
    sweep();
    const timer = setInterval(sweep, SWEEP_EVERY_MS);
    document.addEventListener("visibilitychange", looked);
    window.addEventListener("pageshow", sweep);
    window.addEventListener("storage", elsewhere);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", looked);
      window.removeEventListener("pageshow", sweep);
      window.removeEventListener("storage", elsewhere);
    };
  }, []);
}
