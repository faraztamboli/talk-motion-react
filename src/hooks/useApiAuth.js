import { useCallback, useEffect } from "react";
import { useDispatch, useStore } from "react-redux";
import { apiLogin, apiLogout, fetchMe } from "../api/auth";
import { AUTH_EXPIRED_EVENT, clearTokens, getRefreshToken, hasStoredSession } from "../api/http";
import { decodeJwtPayload } from "../api/remotepyLogin";
import {
  apiAuthFailed,
  apiAuthStarted,
  apiAuthSucceeded,
  apiAuthUnavailable,
} from "../app/features/apiAuthSlice";
import { clearServerFlags, setLastKnownFlags, setServerFlags } from "../app/features/flagsSlice";
import { claimDevice, clearAccountCopies } from "../features/account/deviceOwner";
import { readLastFlags, rememberLastFlags } from "../features/offline/lastFlags";

/** Load the API user and their flags into the store. Flags first, so routes never see a
 * signed-in user with stale flags.
 *
 * `orgs` and `is_platform_admin` are kept as /me gives them (R-6): the conversation setup sends
 * a location's id only when it knows the person's locations, and the API applies that
 * location's private mode only when the id is sent. They only choose what is offered on screen;
 * the API checks every request itself. */
async function establishSession(dispatch) {
  const me = await fetchMe();
  // Before anything reads the device's personal data: another account's is removed (R-1).
  claimDevice("api", me.id);
  // WP15: kept for a person with offline_mode, removed for anyone else (lastFlags.js).
  rememberLastFlags(me.id, me.flags);
  dispatch(setServerFlags(me.flags || {}));
  dispatch(
    apiAuthSucceeded({
      id: me.id,
      username: me.username,
      email: me.email,
      displayName: me.display_name,
      // Read by accountFlags (sidebar Locations / Site analytics), the location picker on
      // ConversationStart, LocationsPage and the admin-only fingerspelling recorder.
      orgs: Array.isArray(me.orgs) ? me.orgs : [],
      is_platform_admin: me.is_platform_admin === true,
    })
  );
  return me;
}

/** The account whose session is stored on this device, read from its token; null when none. */
function storedAccountId() {
  try {
    const sub = decodeJwtPayload(getRefreshToken())?.sub;
    return typeof sub === "string" && sub ? sub : null;
  } catch {
    return null;
  }
}

/**
 * @param {{lastKnown?: boolean}} options  lastKnown: a stored session was being restored (not a
 *   new sign-in). When the server could not be reached at all, the flags it last gave this
 *   account are used, if the device may keep them (WP15, features/offline/lastFlags.js).
 */
function handleSessionError(dispatch, err, { lastKnown = false } = {}) {
  if (err?.status === 401 || err?.status === 403) {
    clearTokens();
    clearAccountCopies();
    dispatch(clearServerFlags());
    dispatch(apiAuthUnavailable());
  } else {
    if (lastKnown && err?.status === 0) {
      const flags = readLastFlags(storedAccountId());
      if (flags) dispatch(setLastKnownFlags(flags));
    }
    dispatch(apiAuthFailed(err?.message || "API unreachable"));
  }
}

/** Mount once (App). Restores a stored API session and reacts to expiry. */
export function useApiAuthBootstrap() {
  const dispatch = useDispatch();
  const store = useStore();

  useEffect(() => {
    if (hasStoredSession()) {
      dispatch(apiAuthStarted());
      establishSession(dispatch).catch((err) => handleSessionError(dispatch, err, { lastKnown: true }));
    } else {
      dispatch(apiAuthUnavailable());
    }

    // The server could not be reached when the page opened: ask again when the device says the
    // network is back, so the account and its flags are the server's again without a reload.
    const onOnline = () => {
      if (!hasStoredSession() || store.getState().apiAuth?.status !== "failed") return;
      establishSession(dispatch).catch((err) => handleSessionError(dispatch, err, { lastKnown: true }));
    };
    window.addEventListener("online", onOnline);

    const onExpired = () => {
      clearAccountCopies();
      dispatch(clearServerFlags());
      dispatch(apiAuthUnavailable());
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
      window.removeEventListener("online", onOnline);
    };
  }, [dispatch, store]);
}

export default function useApiAuth() {
  const dispatch = useDispatch();

  /** Resolves { ok, flags }. Never rejects: the API is optional during the migration. */
  const loginApi = useCallback(
    async (username, password) => {
      dispatch(apiAuthStarted());
      try {
        await apiLogin(username, password);
        const me = await establishSession(dispatch);
        return { ok: true, flags: me.flags || {} };
      } catch (err) {
        handleSessionError(dispatch, err);
        return { ok: false, flags: {}, error: err };
      }
    },
    [dispatch]
  );

  const logoutApi = useCallback(() => {
    apiLogout();
    dispatch(clearServerFlags());
    dispatch(apiAuthUnavailable());
  }, [dispatch]);

  return { loginApi, logoutApi };
}
