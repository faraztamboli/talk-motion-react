import { useCallback, useEffect } from "react";
import { useDispatch } from "react-redux";
import { apiLogin, apiLogout, fetchMe } from "../api/auth";
import { AUTH_EXPIRED_EVENT, clearTokens, hasStoredSession } from "../api/http";
import {
  apiAuthFailed,
  apiAuthStarted,
  apiAuthSucceeded,
  apiAuthUnavailable,
} from "../app/features/apiAuthSlice";
import { clearServerFlags, setServerFlags } from "../app/features/flagsSlice";
import { claimDevice, clearAccountCopies } from "../features/account/deviceOwner";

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

function handleSessionError(dispatch, err) {
  if (err?.status === 401 || err?.status === 403) {
    clearTokens();
    clearAccountCopies();
    dispatch(clearServerFlags());
    dispatch(apiAuthUnavailable());
  } else {
    dispatch(apiAuthFailed(err?.message || "API unreachable"));
  }
}

/** Mount once (App). Restores a stored API session and reacts to expiry. */
export function useApiAuthBootstrap() {
  const dispatch = useDispatch();

  useEffect(() => {
    if (hasStoredSession()) {
      dispatch(apiAuthStarted());
      establishSession(dispatch).catch((err) => handleSessionError(dispatch, err));
    } else {
      dispatch(apiAuthUnavailable());
    }

    const onExpired = () => {
      clearAccountCopies();
      dispatch(clearServerFlags());
      dispatch(apiAuthUnavailable());
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, [dispatch]);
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
