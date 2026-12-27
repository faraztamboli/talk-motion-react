/**
 * What became of the words a person chose to say (REVIEW-R68, R68-W1). No flag: always on.
 *
 * A connection can be gone while the browser still calls it open (a phone that changed networks,
 * a sleeping router). Words sent into it vanish without an error. So nothing a person chose to
 * say is forgotten here until the server has answered for it; until then it is in this list, and
 * the page shows it.
 *
 * States of one entry:
 *   queued    not sent: there is no connection. It is sent when the connection is back in time
 *             (SPEAK_QUEUE_MAX_MS), otherwise it becomes `unsent`
 *   sending   sent, not answered yet
 *   checking  sent, and the connection was lost before an answer: whether the server got it is
 *             not known yet, and is asked when the connection is back
 *   unsent    not said, and known not to be: it waited too long, or the server refused it
 *   unknown   whether it was said cannot be found out. The person decides
 *   unheard   it is in the conversation, and nobody is known to have heard it. The person decides
 * An entry the server has answered for is gone from the list, with one exception (REVIEW-R70, A1).
 * Kept is not heard: when this device is the one to play the words (one shared device), the
 * entry stays, marked `kept`, until their sound has arrived here. The connection can go in
 * between, and then nobody heard them though the conversation shows them. The server says with
 * its answer where the sound went (`sound`), and only this device knows whether it got it.
 * Arrived is not heard either (REVIEW-R71): the device's voice can fail. Then the entry comes back
 * as `unheard`, marked `notPlayed` (bringBack).
 * Words brought back after a reload are marked `recovered`. The server is asked about them; they are
 * never sent again by themselves, in any state, until the person says so (which makes them a new
 * entry).
 *
 * How an answer is recognised:
 *   - a server that says `speak_ack` in its hello answers each message with `speak.accepted`,
 *     and never speaks one message twice, so an unanswered one is simply sent again (or, when
 *     it is too old to be said now, asked about with `speak.check`, which speaks nothing);
 *   - any other server handles the messages of a connection one after the other, and has always
 *     answered `ping` with `pong`. A ping is sent straight after the words, so its pong says the
 *     words were handled; an error naming them says they were not. After a lost connection such
 *     a server is never sent the same words again (it would say them twice): the page looks for
 *     them in the conversation instead, and when they are not there, the person decides.
 *
 * This file only keeps the list. Sending, timers and the connection are useConversationSocket.
 */
export const STATES = { QUEUED: "queued", SENDING: "sending", CHECKING: "checking", UNSENT: "unsent", UNKNOWN: "unknown", UNHEARD: "unheard" };
const { QUEUED, SENDING, CHECKING, UNSENT, UNKNOWN, UNHEARD } = STATES;

export const spokenId = (payload) => payload?.client_msg_id || null;

export function createSpeechOutbox(onChange = () => {}) {
  let entries = [];
  const publish = () =>
    onChange(
      entries.map(({ id, payload, state, slow, refused, notPlayed, recovered }) => ({
        id, payload, state, slow: Boolean(slow), refused: Boolean(refused), notPlayed: Boolean(notPlayed), recovered: Boolean(recovered),
      }))
    );
  const find = (id) => entries.find((e) => e.id === id);
  const set = (id, change) => {
    if (!find(id)) return false;
    entries = entries.map((e) => (e.id === id ? { ...e, ...change } : e));
    publish();
    return true;
  };

  return {
    list: () => entries,
    find,

    /** A decision to speak. The same id again replaces the old entry (the person chose it again). */
    add(payload, { state, at }) {
      const id = spokenId(payload);
      entries = [...entries.filter((e) => e.id !== id), { id, payload, state, at, slow: false }];
      publish();
    },

    /** Words a reload interrupted: sent before it, with no answer seen (undeliveredStore.js). */
    restore(list) {
      const fresh = (list || []).filter((x) => x?.id && x?.text && !find(x.id));
      if (!fresh.length) return;
      entries = [
        ...entries,
        ...fresh.map((x) => ({ id: x.id, payload: { text: x.text, modality: "typed", client_msg_id: x.id }, state: CHECKING, at: null, slow: true, recovered: true })),
      ];
      publish();
    },

    /** It went out: `messageId` is the envelope it was in, `pingId` the ping sent after it. */
    sent(id, { messageId, pingId }) {
      return set(id, { state: SENDING, messageId, pingId, kept: false });
    },

    /** It is in the conversation, as this utterance; its sound is expected here. */
    kept: (id, utteranceId) => set(id, { kept: true, utteranceId }),

    /** The sound of this utterance arrived on this device: nothing is left to tell, unless the
     *  device then cannot play it. Returns the entry it was, for bringBack. */
    sounded(utteranceId) {
      const entry = entries.find((e) => e.utteranceId && e.utteranceId === utteranceId);
      if (!entry) return null;
      entries = entries.filter((e) => e !== entry);
      publish();
      return entry;
    },

    /** The sound arrived and this device could not play it: nobody heard the words. */
    bringBack(entry) {
      if (find(entry.id)) return; // the person has already asked for them again
      entries = [...entries, { ...entry, state: UNHEARD, slow: true, kept: false, notPlayed: true }];
      publish();
    },

    slow(id) {
      const e = find(id);
      return e && !e.slow ? set(id, { slow: true }) : false;
    },

    /** Answered for, taken back or dismissed: nothing is left to tell. */
    remove(id) {
      if (!find(id)) return false;
      entries = entries.filter((e) => e.id !== id);
      publish();
      return true;
    },

    clear() {
      if (!entries.length) return;
      entries = [];
      publish();
    },

    /** `refused`: the server had it and said no, so it was not the connection. */
    toUnsent: (id, { refused = false } = {}) => set(id, { state: UNSENT, slow: true, refused }),
    toUnknown: (id) => set(id, { state: find(id)?.utteranceId ? UNHEARD : UNKNOWN, slow: true }),
    toUnheard: (id, { notPlayed = false } = {}) => set(id, { state: UNHEARD, slow: true, notPlayed }),

    /** The connection is gone: what was on its way is in doubt. */
    connectionLost() {
      if (!entries.some((e) => e.state === SENDING)) return;
      entries = entries.map((e) => (e.state === SENDING ? { ...e, state: CHECKING, slow: true, kept: false, messageId: null, pingId: null } : e));
      publish();
    },

    /** The connection will not come back: what waited is not said, what is in doubt stays so. */
    closed() {
      if (!entries.some((e) => e.state === SENDING || e.state === CHECKING || e.state === QUEUED)) return;
      entries = entries.map((e) => {
        if (e.state === QUEUED) return { ...e, state: UNSENT };
        if (e.state === SENDING || e.state === CHECKING) return { ...e, state: e.utteranceId ? UNHEARD : UNKNOWN, slow: true };
        return e;
      });
      publish();
    },

    /**
     * For a server that gives no answers of its own: look for words in doubt among what this
     * person said since (`texts`, each usable once). Found = said. Words a reload interrupted
     * are not looked for this way: the same words from earlier would pass for them.
     */
    lookFor(texts) {
      const left = [...texts];
      let changed = false;
      entries = entries.filter((e) => {
        if ((e.state !== CHECKING && e.state !== UNKNOWN) || e.at === null) return true;
        const at = left.indexOf(e.payload.text);
        if (at < 0) return true;
        left.splice(at, 1);
        changed = true;
        return false;
      });
      if (changed) publish();
    },

    /** Everything still in doubt stays in doubt: the person is asked. */
    giveUpChecking() {
      if (!entries.some((e) => e.state === CHECKING)) return;
      entries = entries.map((e) => (e.state === CHECKING ? { ...e, state: UNKNOWN, slow: true } : e));
      publish();
    },
  };
}
