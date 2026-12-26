import React from "react";
import { Alert, Button, Result } from "antd";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useFlag } from "../../hooks/useFlag";
import useOnline from "../../hooks/useOnline";
import "./offline.css";

/** The pages that work with no connection, for this person (each has a flag of its own). */
export function useOfflinePages() {
  const { t } = useTranslation();
  const show = useFlag("show_text");
  const phrases = useFlag("phrase_board");
  const pass = useFlag("communication_pass");
  return [
    show && { to: "/show", label: t("offline.pageShow", "Show text") },
    phrases && { to: "/phrases", label: t("offline.pagePhrases", "My phrases") },
    pass && { to: "/pass", label: t("offline.pagePass", "Communication Pass") },
  ].filter(Boolean);
}

/** Links to the pages that work, without the one the person is on. */
function PageLinks({ pages, current = "" }) {
  return (
    <span className="tm-offline__links">
      {pages
        .filter((page) => page.to !== current)
        .map((page) => (
          <Link key={page.to} to={page.to}>
            {page.label}
          </Link>
        ))}
    </span>
  );
}

/** Pages with a connection line of their own: the conversation says more, and more precisely. */
const OWN_NOTICE = /^\/(conversation\/[^/]+|join|c)(\/|$)/i;

/**
 * App-wide line while the device says it has no network (Deaf-first WP15, flag offline_mode).
 * In words: what is wrong, and what still works here. It goes by itself when the network is back.
 *
 * `unreachable`: the app could not reach TalkMotion at all and is saying so in place of the page
 * (App.jsx). A device can believe it has a network when it has none that works (a Wi-Fi that asks
 * for a sign-in, a server that is down), so the pages that still work are named then too.
 */
export default function OfflineNotice({ pathname = "", unreachable = false }) {
  const { t } = useTranslation();
  const on = useFlag("offline_mode");
  const online = useOnline();
  const pages = useOfflinePages();
  if (!on || OWN_NOTICE.test(pathname)) return null;
  if (online && !(unreachable && pages.length)) return null;
  const here = pages.some((page) => pathname === page.to);
  const others = pages.filter((page) => page.to !== pathname);
  let text;
  if (!pages.length) text = t("offline.textNone", "TalkMotion needs one. It carries on by itself when the connection is back.");
  else if (online) text = t("offline.textUnreachable", "These work on this device:");
  else if (!here) text = t("offline.text", "Most of TalkMotion needs one. These still work on this device:");
  else if (others.length) text = t("offline.textHere", "This page still works. So do:");
  else text = t("offline.textHereOnly", "This page still works.");
  // One short block, not a title with a paragraph under it: on a phone it stands above the very
  // pages a person opens when there is no connection, and must leave them the screen.
  return (
    <div className="tm-offline" role="status">
      <Alert
        type="warning"
        showIcon
        message={
          <>
            <strong className="tm-offline__title">
              {online ? t("offline.titleUnreachable", "Some pages work without the server.") : t("offline.title", "No internet connection.")}
            </strong>{" "}
            {text} {pages.length > 0 && <PageLinks pages={pages} current={pathname} />}
          </>
        }
      />
    </div>
  );
}

const NOT_LOADED = /dynamically imported module|module script failed|Failed to fetch|Unable to preload CSS|Loading chunk|Loading CSS chunk/i;

/** Did this page fail because its own program file could not be fetched? */
export function isLoadFailure(error) {
  return NOT_LOADED.test(String(error?.message || error || ""));
}

/**
 * What the app shows in place of a page whose program file could not be fetched (WP15): with no
 * connection that is every page the device has not kept. It says so, and what does work, where
 * before it said "Something went wrong on this page".
 *
 * Trying again loads the app again (`reload`). Showing the page once more is not enough: a
 * program file that failed to load stays failed for as long as the app is open (React.lazy keeps
 * the failure), so "Try again" used to show the same message for ever. Loading again happens by
 * itself only at the moment the device says the network is back, so it cannot repeat in a loop.
 */
const loadAgain = () => globalThis.location?.reload();

export function PageNotLoaded({ reload = loadAgain, pathname = "" }) {
  const { t } = useTranslation();
  const online = useOnline();
  const pages = useOfflinePages();
  const wasOffline = React.useRef(!online);
  React.useEffect(() => {
    if (online && wasOffline.current) reload();
    wasOffline.current = !online;
  }, [online, reload]);
  return (
    <Result
      status="warning"
      className="tm-offline-page"
      title={t("offline.pageTitle", "This page needs an internet connection")}
      subTitle={
        pages.length ? (
          <>
            {t("offline.pageText", "It could not be loaded, and opens by itself when the connection is back. These work without a connection:")}{" "}
            <PageLinks pages={pages} current={pathname} />
          </>
        ) : (
          t("offline.pageTextNone", "It could not be loaded, and opens by itself when the connection is back.")
        )
      }
      extra={
        <Button type="primary" onClick={reload}>
          {t("offline.tryAgain", "Try again")}
        </Button>
      }
    />
  );
}
