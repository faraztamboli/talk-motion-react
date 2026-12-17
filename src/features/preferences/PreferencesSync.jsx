import { useEffect } from "react";
import { useSelector } from "react-redux";
import { useFlag } from "../../hooks/useFlag";
import { setNoticePolicy } from "../../components/accessibility/notices";
import usePreferences, { setAccountUser, setPreferencesEnabled } from "./store";

/**
 * Keeps the preferences store in step with sign-in and the `preferences` flag (Deaf-first WP3).
 * Mounted once (App). Renders nothing and never blocks a page: a slow or failed preferences
 * request leaves the copy already in use on screen.
 *
 * - Signed in to the API: that account's preferences (store.js explains how they reconcile).
 * - Signed out, classic-only or a guest: this device's preferences.
 * - While a stored sign-in is checked, or when the API cannot be reached: the copy kept for that
 *   sign-in, so the screen does not change under the person.
 */
export default function PreferencesSync() {
  const enabled = useFlag("preferences");
  const status = useSelector((state) => state.apiAuth?.status);
  const userId = useSelector((state) => state.apiAuth?.user?.id);
  const [prefs] = usePreferences();
  const notices = prefs.accessibility.notices;

  useEffect(() => {
    setPreferencesEnabled(enabled);
  }, [enabled]);

  useEffect(() => {
    if (status === "authenticated" && userId) setAccountUser(String(userId));
    else if (status === "unavailable") setAccountUser(null);
    // "authenticating" and "failed" (API unreachable): keep what is in use.
  }, [status, userId]);

  useEffect(() => {
    setNoticePolicy({ keep: enabled, untilClosed: enabled && notices === "until_closed" });
  }, [enabled, notices]);

  return null;
}
