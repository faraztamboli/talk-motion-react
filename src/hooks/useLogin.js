import { useRef, useState } from "react";
import JS2Py from "../remotepyjs";
import {  } from "antd";
import { useDispatch } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { login } from "../app/features/loginSlice";
import useLocalStorage from "./useLocalStorage";
import useApiAuth from "./useApiAuth";
import { getAccessToken } from "../api/http";
import {
  API_LOGIN_WAIT_MS,
  isRemotePyLoginOk,
  legacyUsernameOf,
  loginDestination,
  settleWithin,
  signInToRemotePy,
} from "../api/remotepyLogin";
import { readLocalOverrides, resolveFlags } from "../config/flags";
import { claimDevice } from "../features/account/deviceOwner";
import { useNotices } from "../components/accessibility/notices";
import { apiRefusalReason, forgetApiRefusal, rememberApiRefusal } from "../components/apiRefusal";

/** Conversation Mode is on for this API login (server flags, plus dev overrides). */
const wantsConversation = (api) =>
  Boolean(api?.ok) && resolveFlags({ server: api.flags, overrides: readLocalOverrides() }).conversation_v2;

/** The API answered the sign-in with "no" (not "unreachable"): 401 or 403. */
export const apiRefusedSignIn = (answer) => !answer?.ok && [401, 403].includes(answer?.error?.status);

/** Only same-app paths, never "//host" or a full URL. */
export function safeReturnPath(from) {
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//")) return null;
  if (/^\/(login|signup|forgetpassword|resetpassword)(?=$|[/?#])/.test(from)) return null;
  return from;
}

function useLogin() {
  const [loading, setLoading] = useState(false);
  const [, setToken] = useLocalStorage("token", "");
  const [messageApi, contextHolder] = useNotices();

  const navigate = useNavigate();
  const location = useLocation();
  const disptach = useDispatch();
  // A guard that sent the visitor here passes the page they wanted; go back there after login.
  const returnTo = safeReturnPath(location.state?.from);
  // Came from "Sign in again to use Conversation Mode" (W-3).
  const reauth = location.state?.reauth === true;
  const apiAnswerRef = useRef(null);
  // The TalkMotion 2.0 API is the sign-in authority. Legacy-linked accounts then sign in to
  // RemotePy with the API token instead of the password; if the API is down, or RemotePy
  // cannot take the token, login behaves exactly as before.
  const { loginApi } = useApiAuth();

  const success = (text) => {
    messageApi.open({
      type: "success",
      content: text || "Welcome back!",
    });
  };

  const failure = () => {
    messageApi.open({
      type: "error",
      content: "That username and password don't match. Check them and try again.",
    });
  };

  /**
   * `opts.welcome` replaces the welcome message (sign-up says hello differently), and
   * `opts.onFailed` runs instead of the "don't match" message when the sign-in is refused.
   */
  function handleLogin(loginInfo, sessionId, api, opts = {}) {
    const destination = loginDestination(loginInfo, wantsConversation(api));
    if (destination === "dashboard") {
      disptach(login({ token: sessionId }));
      success(opts.welcome);
      // Same 1 s pause and dashboard as before. Conversation Mode, when enabled, is one tap
      // away in the sidebar and quick actions; existing users are never pushed into it.
      const go = (state) => navigate(returnTo || "/", state ? { replace: true, state } : { replace: true });
      if (reauth && apiAnswerRef.current) {
        // W-3a: signing in again only to reach Conversation Mode. If Conversation Mode refused
        // the password, the page they return to says so instead of asking for it again.
        const pause = new Promise((resolve) => setTimeout(resolve, 1000));
        // The answer is also kept for this tab and this sign-in, so a reload still says it (W-3c);
        // a 403 is a switched-off account, not a missing one (W-3d).
        Promise.all([apiAnswerRef.current, pause]).then(([answer]) => {
          const reason = apiRefusedSignIn(answer) ? apiRefusalReason(answer) : null;
          if (reason) rememberApiRefusal(sessionId, reason);
          else forgetApiRefusal();
          if (!reason) go(null);
          else go(reason === "disabled" ? { apiRefused: true, apiRefusedReason: "disabled" } : { apiRefused: true });
        });
      } else {
        setTimeout(() => go(null), 1000);
      }
    } else if (destination === "conversation") {
      // RemotePy did not accept the login. An account that exists only in the new API can
      // still use Conversation Mode.
      success(opts.welcome);
      navigate("/conversation");
    } else {
      setLoading(false);
      if (opts.onFailed) opts.onFailed();
      else failure();
    }
  }

  const onFinish = (values, opts = {}) => {
    setLoading(true);
    // API login first; a RemotePy session id is fetched meanwhile.
    const apiLogin = loginApi(values.username, values.password);
    apiAnswerRef.current = apiLogin;
    const newSessionId = new Promise((resolve) => {
      JS2Py.PythonFunctions.SessionServer.getNewSessionId(resolve);
    }).catch((err) => {
      console.error("RemotePy session unavailable", err);
      return null;
    });
    // A slow API must not hold classic login up for long: past API_LOGIN_WAIT_MS RemotePy
    // gets the password as before, while the API login finishes in the background.
    const apiInTime = settleWithin(apiLogin, API_LOGIN_WAIT_MS, { ok: false, flags: {} });

    Promise.all([newSessionId, apiInTime]).then(async ([sessionId, api]) => {
      let loginInfo = null;
      let method = null;
      if (sessionId) {
        setToken(sessionId);
        try {
          ({ loginInfo, method } = await signInToRemotePy({
            js2py: JS2Py,
            sessionId,
            values,
            api,
            accessToken: api.ok ? getAccessToken() : null,
          }));
        } catch (err) {
          console.error("RemotePy sign-in failed", err);
        }
      }
      // Before Home opens: a previous person's "Used recently" and conversation setup are removed
      // unless this is the same person (W-2: this sign-in never checked, so they showed until
      // the next reload). Signed in with the API token, the classic user is the token's `lu`.
      // The API account signed in a moment ago with the same typed name and password is the same
      // person too.
      if (isRemotePyLoginOk(loginInfo)) {
        const token = method === "token" ? getAccessToken() : null;
        claimDevice("classic", (token && legacyUsernameOf(token)) || values.username, undefined, {
          linked: method === "token" || Boolean(api?.ok),
        });
      }
      // Conversation Mode for API-only accounts needs the API's real answer, however slow.
      handleLogin(loginInfo, sessionId, isRemotePyLoginOk(loginInfo) ? api : await apiLogin, opts);
    });
  };

  return { onFinish, loading, contextHolder };
}

export default useLogin;
