import { createSlice } from "@reduxjs/toolkit";

const MAX_UTTERANCES = 300;

const initialState = {
  conversationId: null,
  socket: "idle", // idle | connecting | open | reconnecting | closed
  ended: false,
  // The last message that arrived live (not loaded from history), for new-message alerts.
  lastLiveId: null,
  error: null, // { code, message } of the last server error
  me: null, // { participantId, role, displayName, isOwner }
  info: null, // { mode, spoken_language, sign_language, settings }
  asrProvider: null,
  asrServerSide: false,
  ttsProvider: null,
  llmAvailable: false,
  // participantId -> { participantId, role, displayName, online, joinedAt, removed, handRaised }
  participants: {},
  utterances: [], // final utterances, oldest first
  partials: {}, // participantId -> text still being recognised
  typing: {}, // participantId -> true
  suggestions: null, // { draftId, kind, items: [{ text }], requestId, available, error, auto }
  speaking: null, // { utteranceId, text } while this device is playing speech
  // AUD-3/AUD-4 (flag audio_intent, the conversation owner's): listening modes and acceptance.
  audioIntent: false,
  // WP7 (flag workspace, the conversation owner's): a guest has no flags, so the server says it.
  workspace: false,
  // WP9 (flag phrase_board, the conversation owner's): quick requests and the larger board.
  phraseBoard: false,
  // WP15 (flag offline_mode, the conversation owner's): the reply kept across a reload, and the
  // device's own voice when nothing can be sent.
  offlineMode: false,
  // WP11 (flag group_conversation, the conversation owner's): people list, raise hand, remove.
  group: false,
  hostId: null, // the participant who started the conversation (sent only for a group)
  // The host removed this person: the page stops, shows why, and keeps none of the words.
  removed: false,
  // R56-A1: this person was away, their place in the group went to someone else, and every place
  // is taken. Not an end: what was said stays on the page, and nothing reconnects until they ask.
  noPlace: false,
  listeningStates: {}, // participantId -> { state, reason } other devices reported
  soundEvent: null, // { participantId, reasons, seq } the last sound that was not words
};

function upsertParticipant(state, p) {
  const known = state.participants[p.participant_id];
  state.participants[p.participant_id] = {
    participantId: p.participant_id,
    role: p.role,
    displayName: p.display_name,
    online: p.online ?? known?.online ?? false,
    // WP11. When they joined gives each person their number, the same on every device.
    joinedAt: p.joined_at ?? known?.joinedAt ?? null,
    removed: p.removed ?? known?.removed ?? false,
    handRaised: p.hand_raised ?? known?.handRaised ?? false,
  };
}

/** A person is no longer here (left, or removed): nothing of theirs stays "in progress". */
function clearLive(state, pid) {
  delete state.partials[pid];
  delete state.typing[pid];
  if (state.participants[pid]) state.participants[pid].handRaised = false;
}

function addUtterances(state, list) {
  const known = new Set(state.utterances.map((u) => u.id));
  for (const u of list) {
    if (!known.has(u.id)) {
      state.utterances.push(u);
      known.add(u.id);
    }
  }
  state.utterances.sort((a, b) => a.id - b.id);
  if (state.utterances.length > MAX_UTTERANCES) {
    state.utterances.splice(0, state.utterances.length - MAX_UTTERANCES);
  }
}

export const conversationV2Slice = createSlice({
  name: "conversationV2",
  initialState,
  reducers: {
    conversationOpened: (state, action) => ({ ...initialState, conversationId: action.payload }),
    socketChanged: (state, action) => {
      state.socket = action.payload;
    },
    helloAck: (state, action) => {
      const p = action.payload;
      state.me = {
        participantId: p.participant_id,
        role: p.role,
        displayName: p.display_name,
        isOwner: Boolean(p.is_owner),
      };
      state.info = p.conversation;
      state.asrProvider = p.asr_provider;
      state.asrServerSide = Boolean(p.asr_server_side);
      state.ttsProvider = p.tts_provider;
      state.llmAvailable = Boolean(p.llm_available);
      state.audioIntent = Boolean(p.audio_intent);
      state.workspace = Boolean(p.workspace);
      state.phraseBoard = Boolean(p.phrase_board);
      state.offlineMode = Boolean(p.offline_mode);
      state.group = Boolean(p.group);
      state.noPlace = false; // let in
      state.hostId = p.host_participant_id || null;
      state.participants = {};
      (p.participants || []).forEach((participant) => upsertParticipant(state, participant));
    },
    participantJoined: (state, action) => {
      upsertParticipant(state, { ...action.payload, online: true });
    },
    participantLeft: (state, action) => {
      upsertParticipant(state, { ...action.payload, online: false });
      clearLive(state, action.payload.participant_id);
    },
    // WP11: the host removed someone. They stay in the list (their earlier lines keep a name).
    participantRemoved: (state, action) => {
      const pid = action.payload.participant_id;
      const known = state.participants[pid];
      if (known) {
        known.removed = true;
        known.online = false;
      }
      clearLive(state, pid);
    },
    // WP11: someone raised or lowered a hand ("I would like a turn").
    handChanged: (state, action) => {
      const { participant_id: pid, raised } = action.payload;
      if (state.participants[pid]) state.participants[pid].handRaised = Boolean(raised);
    },
    utterancePartial: (state, action) => {
      const { participant_id: pid, text } = action.payload;
      state.partials[pid] = text;
    },
    utteranceFinal: (state, action) => {
      addUtterances(state, [action.payload]);
      state.lastLiveId = action.payload.id ?? null;
      delete state.partials[action.payload.participant_id];
    },
    utteranceRejected: (state, action) => {
      // A sound that was not words: no caption, and the words-in-progress line goes.
      const pid = action.payload.participant_id;
      delete state.partials[pid];
      state.soundEvent = { participantId: pid, reasons: action.payload.reasons || [], seq: (state.soundEvent?.seq || 0) + 1 };
    },
    listeningChanged: (state, action) => {
      const { participant_id: pid, state: micState, reason } = action.payload;
      if (pid) state.listeningStates[pid] = { state: micState, reason: reason || null };
    },
    utterancesLoaded: (state, action) => {
      addUtterances(state, action.payload || []);
    },
    utteranceEnriched: (state, action) => {
      const { utterance_id: id, gloss, plain_text: plainText } = action.payload;
      const u = state.utterances.find((item) => item.id === id);
      if (!u) return;
      if (gloss) u.gloss = gloss;
      if (plainText) u.plain_text = plainText;
    },
    typingChanged: (state, action) => {
      const { participant_id: pid, is_typing: isTyping } = action.payload;
      if (isTyping) state.typing[pid] = true;
      else delete state.typing[pid];
    },
    suggestionsReceived: (state, action) => {
      const p = action.payload;
      state.suggestions = {
        draftId: p.draft_id || null,
        kind: p.kind,
        // { text, source: "model" | "note" | "safe" | "fact", note_updated?, note_stale?,
        //   fact_kind?, fact_confirmed?, fact_stale? }
        items: p.items || [],
        // "note_conflict" | "note_stale" | "note_skipped" | "note_withheld": About me needs checking
        // before it is relied on, or was held back on purpose. With confirmed facts (AI-15):
        // "fact_conflict" | "fact_too_many" | "fact_more" | "fact_stale" | "fact_withheld" | "fact_missing".
        notices: p.notices || [],
        requestId: p.request_id || null,
        available: p.available !== false,
        error: p.error || null,
        // Asked for by the app after the other person spoke, not by the person (doc 14).
        auto: Boolean(p.auto),
      };
    },
    suggestionsCleared: (state) => {
      state.suggestions = null;
    },
    speakingStarted: (state, action) => {
      state.speaking = action.payload;
    },
    speakingEnded: (state) => {
      state.speaking = null;
    },
    conversationEnded: (state) => {
      state.ended = true;
      state.partials = {};
      state.typing = {};
    },
    serverError: (state, action) => {
      if (action.payload?.code === "removed") {
        // WP11: the host removed this person. Nothing of the conversation stays on this page.
        state.removed = true;
        state.utterances = [];
        state.partials = {};
        state.typing = {};
        state.suggestions = null;
        state.error = null;
        return;
      }
      if (action.payload?.code === "group_full") {
        // R56-A1: the server let this device in nowhere and closed it. The page says so itself.
        state.noPlace = true;
        state.partials = {};
        state.typing = {};
        state.error = null;
        return;
      }
      state.error = action.payload;
    },
    // The person asks to come back in: the connection is tried once more.
    placeRetried: (state) => {
      state.noPlace = false;
    },
    errorCleared: (state) => {
      state.error = null;
    },
  },
});

export const {
  conversationOpened,
  socketChanged,
  helloAck,
  participantJoined,
  participantLeft,
  participantRemoved,
  handChanged,
  utterancePartial,
  utteranceFinal,
  utteranceRejected,
  listeningChanged,
  utterancesLoaded,
  utteranceEnriched,
  typingChanged,
  suggestionsReceived,
  suggestionsCleared,
  speakingStarted,
  speakingEnded,
  conversationEnded,
  serverError,
  placeRetried,
  errorCleared,
} = conversationV2Slice.actions;

export default conversationV2Slice.reducer;
