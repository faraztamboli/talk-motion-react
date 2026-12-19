import React from "react";
import { useSelector } from "react-redux";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Button, Result, Skeleton } from "antd";
import { useTranslation } from "react-i18next";
import { RECONNECT_NOW_EVENT } from "../hooks/useServerConnection";
import { recalledApiRefusal } from "./apiRefusal";

const skeletonStyle = { padding: "24px", height: "90vh" };

/**
 * Shown on a classic page to someone signed in only to the TalkMotion 2.0 API with an account
 * that has no classic (legacy) user. Linked accounts never see this: useClassicSession signs
 * them in to the classic server with their API token.
 */
function ClassicAccountNeeded() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Result
      status="info"
      title={t("auth.classicNeededTitle", "This part of TalkMotion needs your classic account")}
      subTitle={t(
        "auth.classicNeededBody",
        "You are signed in to Conversation Mode only. Sign in with your TalkMotion username and password to use models, courses and the Subtitle Designer."
      )}
      extra={[
        <Button key="conv" type="primary" onClick={() => navigate("/conversation")}>
          {t("auth.goConversation", "Back to Conversation Mode")}
        </Button>,
        <Button key="login" onClick={() => navigate("/login")}>
          {t("auth.signInClassic", "Sign in with a TalkMotion account")}
        </Button>,
      ]}
    />
  );
}

/** The server never answered since the page loaded; signing in would not help. */
export function ServerUnavailable() {
  const { t } = useTranslation();
  return (
    <Result
      status="warning"
      title={t("server.unavailableTitle", "We can't reach the TalkMotion server")}
      subTitle={t(
        "server.unavailableBody",
        "This page needs the server. We'll keep trying in the background, or you can try again now."
      )}
      extra={
        <Button type="primary" onClick={() => window.dispatchEvent(new CustomEvent(RECONNECT_NOW_EVENT))}>
          {t("server.tryAgain", "Try again")}
        </Button>
      }
    />
  );
}

/** Legacy pages: requires a RemotePy session. */
function RemotePyGuard() {
  const location = useLocation();
  const { checked, isLoggedIn, ssoInProgress } = useSelector((state) => state.login);
  const { phase, everConnected } = useSelector((state) => state.server);
  const apiStatus = useSelector((state) => state.apiAuth.status);

  if (isLoggedIn) return <Outlet />;
  if (!checked) {
    // Not "signed out", only "not checked yet": wait for the socket and the session check.
    if (!everConnected && phase === "offline") return <ServerUnavailable />;
    return <Skeleton active style={skeletonStyle} />;
  }
  if (ssoInProgress || apiStatus === "authenticating") return <Skeleton active style={skeletonStyle} />;
  if (apiStatus === "authenticated") return <ClassicAccountNeeded />;
  return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />;
}

/**
 * Shown on a Conversation Mode page to someone signed in to classic TalkMotion but with no
 * Conversation Mode sign-in on this device (W-3). It used to send them to the login page, which
 * saw the classic sign-in and sent them straight back: an empty page flickering between the
 * two about eight times a second. Now it stays put and says what to do.
 */
export function ApiSignInNeeded({ from }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Result
      status="info"
      title={t("auth.apiNeededTitle", "Sign in again to use Conversation Mode")}
      subTitle={t(
        "auth.apiNeededBody",
        "You are signed in to TalkMotion, but Conversation Mode needs you to enter your password again on this device."
      )}
      extra={[
        <Button key="login" type="primary" onClick={() => navigate("/login", { state: { from, reauth: true } })}>
          {t("auth.signInAgain", "Sign in again")}
        </Button>,
        <Button key="home" onClick={() => navigate("/dashboard")}>
          {t("auth.goHome", "Go to Home")}
        </Button>,
      ]}
    />
  );
}

/**
 * The person signed in again and their classic password worked, but Conversation Mode refused it
 * (W-3a): there is no Conversation Mode account with that username and password ("no_account",
 * a 401), or that account is switched off ("disabled", a 403: W-3d). Asking them to sign in again
 * would bring them straight back here, so this screen says what is true and offers what can work:
 * Home (their other pages still work) or another account.
 */
export function ApiSignInRefused({ from, reason = "no_account" }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Result
      status="info"
      title={t("auth.apiRefusedTitle", "Conversation Mode did not accept this sign-in")}
      subTitle={
        reason === "disabled"
          ? t(
              "auth.apiDisabledBody",
              "Your password opened your TalkMotion account, but your Conversation Mode account is switched off. Your other TalkMotion pages still work. Ask whoever manages your TalkMotion account to switch it back on, or sign in with a different account."
            )
          : t(
              "auth.apiRefusedBody",
              "Your password opened your TalkMotion account, but Conversation Mode has no account with this username and password. Your other TalkMotion pages still work. To use Conversation Mode, sign in with the account you use for it, or ask whoever manages your TalkMotion account to add Conversation Mode."
            )
      }
      extra={[
        <Button key="home" type="primary" onClick={() => navigate("/dashboard")}>
          {t("auth.goHome", "Go to Home")}
        </Button>,
        <Button key="other" onClick={() => navigate("/login", { state: { from, reauth: true } })}>
          {t("auth.useOtherAccount", "Use a different account")}
        </Button>,
      ]}
    />
  );
}

/** The API could not be reached: signing in again would not help (W-3). */
export function ApiUnreachable() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Result
      status="warning"
      title={t("auth.apiUnreachableTitle", "We can't reach Conversation Mode right now")}
      subTitle={t(
        "auth.apiUnreachableBody",
        "Your sign-in is kept on this device. Check the connection and try again."
      )}
      extra={[
        <Button key="again" type="primary" onClick={() => window.location.reload()}>
          {t("server.tryAgain", "Try again")}
        </Button>,
        <Button key="home" onClick={() => navigate("/dashboard")}>
          {t("auth.goHome", "Go to Home")}
        </Button>,
      ]}
    />
  );
}

/**
 * TalkMotion 2.0 pages: requires an API (JWT) session; works without the RemotePy socket.
 * Only someone signed in neither way is sent to the login page, so the two never send each
 * other back and forth (W-3).
 */
function ApiGuard() {
  const location = useLocation();
  const status = useSelector((state) => state.apiAuth.status);
  const classicSignedIn = useSelector((state) => state.login.isLoggedIn);
  const classicSession = useSelector((state) => state.login.token);
  const from = `${location.pathname}${location.search}`;
  if (status === "authenticating") return <Skeleton active style={skeletonStyle} />;
  if (status === "authenticated") return <Outlet />;
  if (status === "failed") return <ApiUnreachable />;
  if (classicSignedIn) {
    // Came back from signing in again, and Conversation Mode refused that sign-in (W-3a); or
    // did earlier in this tab with this same sign-in, before a reload (W-3c).
    if (location.state?.apiRefused === true) {
      const reason = location.state.apiRefusedReason === "disabled" ? "disabled" : "no_account";
      return <ApiSignInRefused from={from} reason={reason} />;
    }
    const remembered = recalledApiRefusal(classicSession);
    if (remembered) return <ApiSignInRefused from={from} reason={remembered} />;
    return <ApiSignInNeeded from={from} />;
  }
  return <Navigate to="/login" replace state={{ from }} />;
}

/**
 * Pages for anyone signed in either way (the Accessibility settings): an API session or a classic
 * one. A stored API sign-in that cannot be checked because the API is down still opens the page,
 * which then works from the copy kept on this device.
 */
function AnySessionGuard() {
  const location = useLocation();
  const apiStatus = useSelector((state) => state.apiAuth.status);
  const { checked, isLoggedIn } = useSelector((state) => state.login);
  const { phase } = useSelector((state) => state.server);
  if (isLoggedIn || apiStatus === "authenticated" || apiStatus === "failed") return <Outlet />;
  if (apiStatus === "authenticating" || (!checked && phase !== "offline")) return <Skeleton active style={skeletonStyle} />;
  return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />;
}

/**
 * Route guard.
 * @param {"remotepy"|"api"|"any"} auth which session the page needs (default: remotepy)
 */
function PrivateRoute({ auth = "remotepy" }) {
  if (auth === "api") return <ApiGuard />;
  if (auth === "any") return <AnySessionGuard />;
  return <RemotePyGuard />;
}

export default PrivateRoute;
