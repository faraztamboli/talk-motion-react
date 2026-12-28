import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Input, Skeleton } from "antd";
import {
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ExpandOutlined,
  QrcodeOutlined,
} from "@ant-design/icons";
import { useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import NotFound from "../../pages/Errors/404Error";
import { useFlag, useFlagsReady } from "../../hooks/useFlag";
import useOnline from "../../hooks/useOnline";
import useStillHere from "../../hooks/useStillHere";
import { getAccessToken } from "../../api/http";
import { readLastSetup, startConversation, venueLocations } from "../conversation/setup";
// Not loaded on demand: the card must open large after the connection is gone.
import ShowText from "../showText/ShowText";
import PassCard from "./PassCard";
import PassEditor from "./PassEditor";
import { downloadCardImage } from "./passImage";
import { cardSections, cardShowText, cardText } from "./passText";
import usePass from "./usePass";
import "./pass.css";

function holdsSession() {
  try {
    return Boolean(getAccessToken());
  } catch {
    return false;
  }
}

/**
 * /pass (Deaf-first WP10, TM-PASS-001…003, flag `communication_pass`): the Communication Pass, a
 * card a person writes to show someone how to communicate with them. It can be shown large on
 * this screen, copied as text, or saved as a picture.
 *
 * The card belongs to an account, so the page asks for one. It is kept on this device after it
 * was loaded, until sign-out, so it can still be shown when the connection is gone (once the
 * page itself is open: the app has no offline copy of its pages).
 *
 * "Talk on their phone" starts a new conversation for two phones and opens it; its code is shown
 * there as a QR code. The other person joins that conversation and nothing else: the card holds
 * no code and no link of its own, and neither does its picture.
 */
export default function PassPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const enabled = useFlag("communication_pass");
  const ready = useFlagsReady();
  const conversations = useFlag("conversation_v2");
  const authenticated = useSelector((state) => state.apiAuth?.status === "authenticated");
  const userId = useSelector((state) => state.apiAuth?.user?.id) || null;
  const orgs = useSelector((state) => state.apiAuth?.user?.orgs);
  const locations = useMemo(() => venueLocations(orgs), [orgs]);
  // Without a connection the account cannot be checked; the device still holds the session.
  const signedIn = authenticated || holdsSession();
  const pass = usePass({ enabled: ready && enabled && signedIn, user: userId });
  const online = useOnline();
  const stillHere = useStillHere();
  // The connection may go while the card is on the screen (REVIEW-R97, P2): from then on it is the kept one.
  const kept = pass.fromDevice || !online;
  const { fromDevice, reload } = pass;
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && fromDevice) reload();
    wasOnline.current = online;
  }, [online, fromDevice, reload]);

  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState(null);
  const [status, setStatus] = useState(null); // { tone: "ok" | "problem", text }
  const [copyBox, setCopyBox] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(null);
  const headingRef = useRef(null);
  const copyBoxRef = useRef(null);

  const sections = useMemo(() => cardSections(pass.card, t), [pass.card, t]);

  if (!ready) return <Skeleton active style={{ padding: "24px", height: "90vh" }} />;
  if (!enabled) return <NotFound />;

  const say = (tone, text) => setStatus({ tone, text });

  const copy = async () => {
    const text = cardText(pass.card, t);
    setCopyBox(null);
    try {
      await navigator.clipboard.writeText(text);
      say("ok", t("pass.copied", "Copied. You can paste your card into a message or a note."));
    } catch {
      // No clipboard here (an old browser, or not allowed): the text is put on the page to select.
      setCopyBox(text);
      say("problem", t("pass.notCopied", "Copying did not work here. The text is below: select it and copy it."));
      setTimeout(() => copyBoxRef.current?.focus({ cursor: "all" }), 0);
    }
  };

  const download = async () => {
    setBusy("picture");
    const done = await downloadCardImage(sections);
    setBusy(null);
    if (done) say("ok", t("pass.downloaded", "The picture communication-pass.png was made and given to your browser. Some phones save it, others open it: look in your downloads or photos."));
    else say("problem", t("pass.notDownloaded", "The picture could not be made on this device. You can still show or copy your card."));
  };

  const talk = async () => {
    setBusy("talk");
    try {
      const last = readLastSetup();
      const next = await startConversation(
        { role: "primary", mode: "two_device", plainLanguage: last?.plainLanguage === true, location: last?.location || null },
        { locations, stillHere }
      );
      if (next) navigate(next.path, { state: next.state });
    } catch {
      setBusy(null);
      say("problem", t("pass.notStarted", "The conversation could not be started. Check your connection and try again."));
    }
  };

  const save = async (card) => {
    const stored = await pass.save(card);
    setEditing(false);
    setConfirmDelete(false);
    say("ok", stored ? t("pass.saved", "Your card is saved.") : t("pass.emptied", "Your card is empty, so nothing is stored."));
    setTimeout(() => headingRef.current?.focus(), 0);
  };

  const remove = async () => {
    setBusy("delete");
    try {
      await pass.remove();
      setConfirmDelete(false);
      setEditing(false);
      say("ok", t("pass.deleted", "Your card is deleted, here and on this device."));
      setTimeout(() => headingRef.current?.focus(), 0);
    } catch {
      say("problem", t("pass.notDeleted", "Your card could not be deleted. Check your connection and try again."));
    }
    setBusy(null);
  };

  const heading = (
    <h1 ref={headingRef} tabIndex={-1}>
      {t("pass.title", "Communication Pass")}
    </h1>
  );
  const lead = (
    <p className="tm-pass-page__lead">
      {t(
        "pass.lead",
        "A card that tells someone how to communicate with you. Show it large on this screen, copy it as text, or save it as a picture."
      )}
    </p>
  );
  const statusLine = (
    <p className={`tm-pass-page__status${status?.tone === "problem" ? " tm-pass-page__status--problem" : ""}`} role="status">
      {status?.text || ""}
    </p>
  );

  if (!signedIn) {
    return (
      <div className="tm-pass-page">
        {heading}
        {lead}
        <p className="tm-pass-page__account">
          {t("pass.needsAccount", "Your card is kept with your account, so that it is on every device you sign in on.")}
        </p>
        <div className="tm-pass-page__actions">
          <Link className="tm-pass-page__link" to="/login" state={{ from: "/pass" }}>
            {t("pass.logIn", "Log in to make your card")}
          </Link>
          <Link className="tm-pass-page__link" to="/signup">
            {t("pass.signUp", "Create an account")}
          </Link>
        </div>
      </div>
    );
  }

  if (pass.loading) {
    return (
      <div className="tm-pass-page">
        {heading}
        {lead}
        <Skeleton active />
      </div>
    );
  }

  const noCard = !pass.saved;
  if (noCard && pass.error) {
    return (
      <div className="tm-pass-page">
        {heading}
        {lead}
        <Alert
          type="warning"
          showIcon
          message={t("pass.notLoaded", "Your card could not be loaded.")}
          description={
            pass.refused
              ? t("pass.notLoadedRefused", "The server answered, but did not give your card. This is not your connection. Try again later.")
              : t("pass.notLoadedMore", "Check your connection and try again.")
          }
          action={<Button onClick={() => pass.reload()}>{t("pass.retry", "Try again")}</Button>}
        />
      </div>
    );
  }

  if (noCard || editing) {
    return (
      <div className="tm-pass-page">
        {heading}
        {lead}
        {statusLine}
        <PassEditor card={pass.card} onSave={save} onCancel={pass.saved ? () => setEditing(false) : null} />
      </div>
    );
  }

  return (
    <div className="tm-pass-page">
      {heading}
      {lead}
      {/* always there, so that a screen reader says it when the connection goes */}
      <div aria-live="polite">
        {kept && (
          <Alert
            className="tm-pass-page__notice"
            type="info"
            showIcon
            role="presentation"
            message={
              online
                ? t("pass.fromDevice", "This is the card kept on this device. It could not be loaded just now.")
                : t(
                    "pass.offline",
                    "No internet connection. This is the card kept on this device. You can show it, copy it or save it as a picture. You can change or delete it when you are connected again."
                  )
            }
            action={online && <Button onClick={() => pass.reload()}>{t("pass.retry", "Try again")}</Button>}
          />
        )}
      </div>
      <PassCard sections={sections} />
      <div className="tm-pass-page__actions">
        <Button
          type="primary"
          size="large"
          icon={<ExpandOutlined aria-hidden />}
          onClick={() => setShown(cardShowText(pass.card, t))}
        >
          {t("pass.show", "Show it large")}
        </Button>
        <Button size="large" icon={<CopyOutlined aria-hidden />} onClick={copy}>
          {t("pass.copy", "Copy as text")}
        </Button>
        <Button size="large" icon={<DownloadOutlined aria-hidden />} loading={busy === "picture"} onClick={download}>
          {t("pass.download", "Save as a picture")}
        </Button>
        {!kept && (
          <Button size="large" icon={<EditOutlined aria-hidden />} onClick={() => setEditing(true)}>
            {t("pass.edit", "Change my card")}
          </Button>
        )}
      </div>
      {statusLine}
      {copyBox !== null && (
        <Input.TextArea
          ref={copyBoxRef}
          className="tm-pass-page__copybox"
          readOnly
          value={copyBox}
          autoSize={{ minRows: 4, maxRows: 14 }}
          aria-label={t("pass.copyBox", "Your card as text")}
        />
      )}

      {conversations && !kept && (
        <section className="tm-pass-page__talk" aria-labelledby="tm-pass-talk">
          <h2 id="tm-pass-talk">{t("pass.talk.title", "Talk on their phone")}</h2>
          <p>
            {t(
              "pass.talk.lead",
              "Start a new conversation and show its code. The other person scans it with their camera and joins on their own phone. They see that conversation only: not your card, your account or anything you said before."
            )}
          </p>
          <Button size="large" icon={<QrcodeOutlined aria-hidden />} loading={busy === "talk"} onClick={talk}>
            {t("pass.talk.start", "Start a conversation and show the code")}
          </Button>
        </section>
      )}

      {!kept && (
        <section className="tm-pass-page__delete" aria-labelledby="tm-pass-delete">
          <h2 id="tm-pass-delete">{t("pass.delete.title", "Delete my card")}</h2>
          {!confirmDelete ? (
            <Button size="large" danger icon={<DeleteOutlined aria-hidden />} onClick={() => setConfirmDelete(true)}>
              {t("pass.delete.start", "Delete my card")}
            </Button>
          ) : (
            <div className="tm-pass-page__confirm" role="group" aria-label={t("pass.delete.confirm", "Delete your card?")}>
              <p>{t("pass.delete.more", "Delete your card? It is removed from your account and from this device. A picture you saved stays where you saved it.")}</p>
              <div className="tm-pass-page__actions">
                <Button size="large" danger type="primary" loading={busy === "delete"} onClick={remove} autoFocus>
                  {t("pass.delete.yes", "Yes, delete it")}
                </Button>
                <Button size="large" onClick={() => setConfirmDelete(false)}>
                  {t("pass.delete.no", "Keep it")}
                </Button>
              </div>
            </div>
          )}
        </section>
      )}

      {shown !== null && (
        <ShowText
          fixed
          text={shown}
          onTextChange={() => {}}
          onClose={() => setShown(null)}
          closeLabel={t("showText.back", "Back")}
          label={t("pass.title", "Communication Pass")}
        />
      )}
    </div>
  );
}