/**
 * Group conversations (Deaf-first WP11, flag group_conversation of the person who started the
 * conversation; hello.ack says `group`).
 *
 * Every person gets a number, in the order they joined, and one of six colours in turn. The
 * number and the name are always shown, so colour is never the only way to tell two people apart
 * (TM-INV-009): the seventh person shares the first person's colour and not their number. A
 * person the host removed keeps their number, so nobody else's number changes.
 */
import { SPEAKER_COLOURS } from "../../theme/tokens";

export const PERSON_COLOURS = SPEAKER_COLOURS.length;

/** participantId -> number from 1, by when each person joined (the same order on every device). */
export function seatNumbers(participants) {
  const list = Object.values(participants || {});
  list.sort((a, b) => {
    // Someone whose join time is not known yet comes after everyone whose time is known.
    const at = a.joinedAt || "\uffff";
    const bt = b.joinedAt || "\uffff";
    if (at !== bt) return at < bt ? -1 : 1;
    return a.participantId < b.participantId ? -1 : a.participantId > b.participantId ? 1 : 0;
  });
  const seats = {};
  list.forEach((p, i) => {
    seats[p.participantId] = i + 1;
  });
  return seats;
}

/** Which of the six colours a number gets: 1 to 6, then round again. */
export function colourOf(number) {
  return ((Math.max(1, number) - 1) % PERSON_COLOURS) + 1;
}

/** People still in the conversation (not removed), in number order. */
export function peopleHere(participants, seats) {
  return Object.values(participants || {})
    .filter((p) => !p.removed)
    .sort((a, b) => (seats[a.participantId] || 0) - (seats[b.participantId] || 0));
}

/**
 * Speech that a device heard and that nobody can be named for: the device belongs to a person
 * who reads captions (role "primary": they type or sign, they do not speak), so its microphone
 * heard someone near it. It is labelled "Speaker not identified", never with the device owner's
 * name (TM-COMM-002).
 */
export function isUnidentifiedSpeech(participant, spoken) {
  return Boolean(spoken) && participant?.role === "primary";
}

const NOTICE_KEY = (conversationId) => `tm_conv_group_notice:${conversationId}`;

/** Whether this person already read the "what joining means" notice of this conversation. */
export function noticeSeen(conversationId) {
  try {
    return sessionStorage.getItem(NOTICE_KEY(conversationId)) === "1";
  } catch {
    return false;
  }
}

export function markNoticeSeen(conversationId) {
  try {
    sessionStorage.setItem(NOTICE_KEY(conversationId), "1");
  } catch {
    // storage unavailable: the notice shows again after a reload
  }
}
