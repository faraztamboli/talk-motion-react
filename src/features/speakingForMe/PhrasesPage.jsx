import React, { useState } from "react";
import { Alert, Button, Skeleton } from "antd";
import { ExpandOutlined } from "@ant-design/icons";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import NotFound from "../../pages/Errors/404Error";
import { useFlag, useFlagsReady } from "../../hooks/useFlag";
import { getAccessToken } from "../../api/http";
// Not loaded on demand: a phrase must open large after the connection is gone.
import ShowText from "../showText/ShowText";
import PhraseBoard from "./PhraseBoard";
import useQuickPhrases from "./useQuickPhrases";
import "./speakingForMe.css";

function holdsSession() {
  try {
    return Boolean(getAccessToken());
  } catch {
    return false;
  }
}

/**
 * /phrases (Deaf-first WP9, TM-PHR-001…004, flag `phrase_board`): the phrase board on a page of
 * its own, for when there is no conversation. A tap shows the phrase large on this screen to the
 * person in front of you. Nothing is sent or spoken.
 *
 * No account is needed: without one the built-in phrases are shown. The board that was last
 * loaded is kept on this device, so the page still has its phrases when the connection is gone
 * (once the page itself is open: the app has no offline copy of its pages).
 */
export default function PhrasesPage() {
  const { t } = useTranslation();
  const enabled = useFlag("phrase_board");
  const ready = useFlagsReady();
  const speakingPage = useFlag("conversation_v2");
  const authenticated = useSelector((state) => state.apiAuth?.status === "authenticated");
  // Without a connection the account cannot be checked; the device still holds the person's
  // session, and that decides whose kept board is read.
  const signedIn = authenticated || holdsSession();
  const phrases = useQuickPhrases({ signedIn, enabled: ready && enabled, repair: true, keep: true });
  const [shown, setShown] = useState(null);

  if (!ready) return <Skeleton active style={{ padding: "24px", height: "90vh" }} />;
  if (!enabled) return <NotFound />;

  const nothing = !phrases.loading && phrases.items.length === 0;

  return (
    <div className="sfm-phrases-page">
      <h1>{t("phrases.title", "Phrases")}</h1>
      <p className="sfm-phrases-page__lead">
        {t(
          "phrases.lead",
          "Tap a phrase to show it large to the person in front of you. It stays on this screen: nothing is sent or spoken."
        )}
      </p>
      {nothing && phrases.error && (
        <Alert
          type="warning"
          showIcon
          message={t("phrases.notLoaded", "Your phrases could not be loaded.")}
          description={t("phrases.notLoadedMore", "Check your connection and try again.")}
          action={<Button onClick={() => phrases.reload()}>{t("phrases.retry", "Try again")}</Button>}
        />
      )}
      {!(nothing && phrases.error) && (
        <PhraseBoard
          large
          phrases={phrases.items}
          loading={phrases.loading}
          onSpeak={(phrase) => setShown(phrase.text)}
          action={t("phrases.show", "Show")}
          icon={<ExpandOutlined aria-hidden />}
          manageLink={authenticated && speakingPage}
          notice={
            phrases.fromDevice
              ? t("speaking.fromDevice", "These are the phrases kept on this device. They could not be loaded just now.")
              : null
          }
        />
      )}
      {shown !== null && (
        <ShowText text={shown} onTextChange={setShown} onClose={() => setShown(null)} closeLabel={t("showText.back", "Back")} />
      )}
    </div>
  );
}
