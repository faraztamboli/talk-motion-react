import React, { useEffect, useRef, useState } from "react";
import { Button } from "antd";
import { TeamOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import AccessibleModal from "../../../components/accessibility/AccessibleModal";
import { colourOf, peopleHere } from "../group";

/** How long "Riley joined" stays on the line under the header. */
export const GROUP_EVENT_MS = 8000;
/** Raise hand is offered from this many people: with two, there is nobody to take turns with. */
export const HAND_FROM = 3;

/** A raised hand. Drawn here: the icon set in use has none. */
export function HandIcon() {
  return (
    <svg className="conv-hand-icon" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false">
      <path
        d="M8 11V5.5a1.5 1.5 0 0 1 3 0V10m0-.5v-6a1.5 1.5 0 0 1 3 0V10m0-4.5a1.5 1.5 0 0 1 3 0V12m0-3.5a1.5 1.5 0 0 1 3 0V15a6.5 6.5 0 0 1-6.5 6.5h-1.2a6 6 0 0 1-4.6-2.2L3.6 14a1.6 1.6 0 0 1 2.5-2L8 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * A person's number on their colour. The number is text (a screen reader says it with the name),
 * and the name always stands next to it.
 */
export function PersonNumber({ number }) {
  if (!number) return null;
  return (
    <span className="conv-person-number" data-colour={colourOf(number)}>
      {number}
    </span>
  );
}

function PersonRow({ person, number, me, host, talking, typing, canRemove, canLower, onRemove, onLower }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = person.displayName;
  // Everything about the person is said in words: who they are, whether they are here, their hand.
  const facts = [
    me && t("group.you", "you"),
    host && t("group.host", "host"),
    person.online ? t("conversation.online", "here") : t("conversation.away", "away"),
    person.handRaised && t("group.handUp", "hand up"),
    talking && t("group.speakingNow", "speaking now"),
    typing && t("group.typingNow", "typing"),
  ].filter(Boolean);

  const remove = async () => {
    setBusy(true);
    try {
      await onRemove(person);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  return (
    <li className={`conv-person${person.handRaised ? " has-hand" : ""}`}>
      <div className="conv-person__who">
        <PersonNumber number={number} />
        <span className="conv-person__name">{name}</span>
        {person.handRaised && <HandIcon />}
        <span className="conv-person__facts">{facts.join(" · ")}</span>
      </div>
      {(canLower || canRemove) && !asking && (
        <div className="conv-person__actions">
          {canLower && (
            <Button size="small" onClick={() => onLower(person)}>
              {t("group.lowerTheirHand", "Lower hand")}
              <span className="tm-visually-hidden">: {name}</span>
            </Button>
          )}
          {canRemove && (
            <Button size="small" danger onClick={() => setAsking(true)}>
              {t("group.remove", "Remove")}
              <span className="tm-visually-hidden">: {name}</span>
            </Button>
          )}
        </div>
      )}
      {asking && (
        <div className="conv-person__confirm" role="group" aria-label={`${t("group.remove", "Remove")}: ${name}`}>
          <p>
            {t(
              "group.removeWarning",
              "They will not be able to read or say anything more in this conversation. The join code stops working too: to let anyone else in, make a new one."
            )}
          </p>
          <div className="conv-person__actions">
            <Button danger type="primary" loading={busy} onClick={remove} data-autofocus>
              {t("group.removeYes", "Remove")} {name}
            </Button>
            <Button disabled={busy} onClick={() => setAsking(false)}>
              {t("group.removeNo", "Keep")} {name}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * The line under the header of a group conversation: a button that opens the list of people, a
 * raise-hand button once there are three people, and one line of words that says whose hand is up
 * and who just joined or was removed.
 *
 * The list gives every person their number, colour and name, and in words: you, host, here or
 * away, hand up, speaking now, typing. The person who started the conversation can remove
 * someone (asked twice) and lower someone's hand.
 */
export default function GroupBar({
  participants,
  seats,
  meId,
  hostId,
  isOwner,
  connected,
  talking = {},
  typing = {},
  onHand,
  onLowerHand,
  onRemove,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [event, setEvent] = useState("");
  const here = peopleHere(participants, seats);
  const gone = Object.values(participants).filter((p) => p.removed);
  const me = participants[meId];
  const myHand = Boolean(me?.handRaised);
  const label = (p) => `${seats[p.participantId] || ""} ${p.displayName}`.trim();

  // One line for what just changed among the people. Compared with what was there before, so a
  // reconnect (the whole list arrives again) announces nothing.
  const before = useRef(null);
  const timer = useRef(null);
  useEffect(() => {
    const now = {};
    Object.values(participants).forEach((p) => {
      now[p.participantId] = { online: p.online, removed: p.removed, name: label(p) };
    });
    const was = before.current;
    before.current = now;
    if (!was || !Object.keys(was).length) return;
    let said = "";
    Object.entries(now).forEach(([pid, p]) => {
      if (pid === meId) return;
      const old = was[pid];
      if (p.removed && !old?.removed) said = `${p.name}: ${t("group.wasRemoved", "removed from the conversation by the host")}`;
      // Someone already in the list whose connection came back is back, not joining again (R53-W1).
      else if (!p.removed && p.online && !old?.online) {
        said = `${p.name}: ${old ? t("group.back", "is back") : t("group.joined", "joined the conversation")}`;
      }
      else if (!p.removed && !p.online && old?.online) said = `${p.name}: ${t("group.left", "is away")}`;
    });
    if (!said) return;
    setEvent(said);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setEvent(""), GROUP_EVENT_MS);
    // `label` reads only participants and seats, which are listed
  }, [participants, seats, meId, t]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const hands = here.filter((p) => p.handRaised && p.participantId !== meId);
  const handWords = [
    myHand && t("group.yourHandUp", "Your hand is up."),
    hands.length > 0 && `${t("group.handsUp", "Hand up")}: ${hands.map(label).join(", ")}.`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="conv-group">
      <Button className="conv-group__people" icon={<TeamOutlined aria-hidden />} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {t("group.people", "People")} ({here.length})
      </Button>
      {here.length >= HAND_FROM && (
        <Button
          className={`conv-group__hand${myHand ? " is-up" : ""}`}
          icon={<HandIcon />}
          aria-pressed={myHand}
          disabled={!connected}
          onClick={() => onHand(!myHand)}
        >
          {myHand ? t("group.lowerHand", "Lower hand") : t("group.raiseHand", "Raise hand")}
        </Button>
      )}
      {/* Always in the page, so a screen reader is told when the words change. */}
      <p className="conv-group__line" role="status" aria-live="polite">
        {handWords && (
          <span className="conv-group__hands">
            <HandIcon /> {handWords}
          </span>
        )}
        {event && <span className="conv-group__event">{event}</span>}
      </p>

      <AccessibleModal
        open={open}
        onClose={() => setOpen(false)}
        title={t("group.peopleTitle", "People in this conversation")}
        dirty={false}
        wrapClassName="conv-people-dialog"
        footer={[
          <Button key="done" type="primary" onClick={() => setOpen(false)}>
            {t("conversation.done", "Done")}
          </Button>,
        ]}
      >
        <ul className="conv-people">
          {here.map((p) => {
            const mine = p.participantId === meId;
            return (
              <PersonRow
                key={p.participantId}
                person={p}
                number={seats[p.participantId]}
                me={mine}
                host={p.participantId === hostId}
                talking={Boolean(talking[p.participantId])}
                typing={Boolean(typing[p.participantId])}
                canRemove={isOwner && !mine}
                canLower={isOwner && !mine && p.handRaised}
                onRemove={onRemove}
                onLower={onLowerHand}
              />
            );
          })}
        </ul>
        {gone.length > 0 && (
          <>
            <h3 className="conv-people__heading">{t("group.removedHeading", "Removed by the host")}</h3>
            <ul className="conv-people conv-people--gone">
              {gone.map((p) => (
                <li key={p.participantId} className="conv-person">
                  <div className="conv-person__who">
                    <PersonNumber number={seats[p.participantId]} />
                    <span className="conv-person__name">{p.displayName}</span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="conv-people__note">
          {isOwner
            ? t(
                "group.noteHost",
                "Everyone here sees what is said as captions, with the name of who said it. Someone who joins later can read what was said before they came."
              )
            : t(
                "group.noteGuest",
                "Everyone here sees your name and what you say or type. The person marked host started the conversation and can remove people."
              )}
        </p>
      </AccessibleModal>
    </div>
  );
}
