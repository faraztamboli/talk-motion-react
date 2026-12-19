/**
 * AUD-3/AUD-4 through the real ConversationView (flag audio_intent arrives in hello.ack, from the
 * conversation owner). Recognisers, microphone, speech output and the avatar are stand-ins;
 * every transcript is synthetic.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView, { AUTO_SUGGEST_DELAY_MS } from "./components/ConversationView";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";
import { LISTEN_MODE_KEY } from "./channels";
import { cameraStarted, cameraStopped } from "../landmarks/cameraActivity";

const mic = vi.hoisted(() => ({ props: null, error: null }));
const browserAsr = vi.hoisted(() => ({ props: null, error: null }));
const tts = vi.hoisted(() => ({ props: null }));
const avatar = vi.hoisted(() => ({ props: null }));

vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: (props) => {
    mic.props = props;
    return { supported: true, active: Boolean(props.enabled), level: 0.3, error: mic.error };
  },
  micStreamSupported: () => true,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: (props) => {
    browserAsr.props = props;
    return { supported: true, listening: Boolean(props.enabled), error: browserAsr.error };
  },
  browserASRSupported: () => true,
}));
vi.mock("./hooks/useTTSPlayer", async (importOriginal) => ({
  ...(await importOriginal()),
  default: (props) => {
    tts.props = props;
    return { begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {} };
  },
}));
vi.mock("./components/TheirWordsInSign", () => ({
  default: (props) => {
    avatar.props = props;
    return <div>avatar</div>;
  },
}));
vi.mock("../signInput/SignDraftTray", () => ({ default: () => <div>sign tray</div> }));
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const env = (type, payload) => ({ id: "x", type, conversation_id: "c1", payload });

function hello({ audioIntent = true, mode = "two_device", serverAsr = false, llm = false, role = "primary" } = {}) {
  return env("hello.ack", {
    participant_id: "me",
    role,
    display_name: "Me",
    is_owner: true,
    conversation: { mode, settings: {}, spoken_language: "en" },
    asr_provider: serverAsr ? "kyutai" : "browser",
    asr_server_side: serverAsr,
    tts_provider: "browser",
    llm_available: llm,
    audio_intent: audioIntent,
    participants: [
      { participant_id: "me", role, display_name: "Me", online: true },
      { participant_id: "pat", role: "partner", display_name: "Pat", online: true },
    ],
  });
}

let nextId = 1;
function final(text, acceptance, participant = "pat") {
  return env("utterance.final", {
    id: nextId++,
    participant_id: participant,
    source: "speech",
    modality: "speech_browser",
    text,
    acceptance: acceptance ? { outcome: acceptance, reasons: acceptance === "uncertain" ? ["vocal_sound_only"] : [], policy: "aud4-4", words_kept: acceptance === "accepted" } : null,
  });
}

function open({ flags = {}, startWith = null, ...helloArgs } = {}) {
  renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} startWith={startWith} />, {
    preloadedState: { flags: flagsState({ conversation_v2: true, ...flags }) },
  });
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello(helloArgs)));
  return ws;
}

const sent = (ws, type) => ws.sentJson().filter((m) => m.type === type);
const lastListening = (ws) => sent(ws, "listening.state").at(-1)?.payload;
/** The microphone line in the audio bar. */
const micLine = () => document.querySelector(".conv-audio-bar__mic").textContent;
/** "More": every channel, in the panel. */
function more() {
  const button = screen.getByRole("button", { name: "More" });
  if (button.getAttribute("aria-expanded") !== "true") fireEvent.click(button);
  return within(screen.getByRole("list", { name: "What this device is doing" }));
}
const listen = () => fireEvent.click(screen.getByRole("button", { name: /^(Start|Resume) listening$/ }));
const modes = () => within(screen.getByRole("group", { name: "How this device listens" }));
const mode = (name) => fireEvent.click(modes().getByRole("radio", { name }));
const checkedMode = () => modes().getAllByRole("radio").find((r) => r.checked)?.closest("label").textContent;
/** A caption by its words (each word is its own tap-to-see-the-sign button). */
const captionOf = (text) =>
  [...document.querySelectorAll(".conv-caption")].find((c) => c.querySelector(".conv-text")?.textContent === text);
const wait = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));

describe("listening modes and unclear speech (AUD-3/AUD-4, D-27)", () => {
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
    resetPreferencesForTests();
    localStorage.clear();
    mic.props = browserAsr.props = tts.props = avatar.props = null;
    mic.error = browserAsr.error = null;
  });
  afterEach(() => restore());

  it("changes nothing when the owner's flag is off", async () => {
    localStorage.setItem("tm_conv_their_words", "avatar");
    const ws = open({ audioIntent: false });
    await screen.findByText("avatar");
    expect(document.querySelector(".conv-audio-bar")).toBeNull();
    expect(screen.getByRole("switch", { name: "Listen to speech" })).toBeTruthy();
    act(() => ws.serverSend(final("Hmm.", "uncertain")));
    expect(screen.queryByText(/Speech unclear/)).toBeNull();
    expect(avatar.props.sentences.map((s) => s.text)).toEqual(["Hmm."]);
    expect(sent(ws, "listening.state")).toHaveLength(0);
  });

  it("one compact bar under the conversation: microphone, one action, three modes, More", () => {
    open();
    const bar = document.querySelector(".conv-audio-bar");
    expect(bar.getAttribute("aria-label")).toBe("Microphone and listening");
    // Not inside the scrolling conversation area, and not over it.
    expect(bar.closest(".conv-main")).toBeNull();
    expect(bar.closest(".conv-captions")).toBeNull();
    expect(screen.queryByRole("switch", { name: "Listen to speech" })).toBeNull();
    expect(micLine()).toBe("Microphone: Off");
    expect(screen.getByRole("button", { name: "Start listening" })).toBeTruthy();
    expect(modes().getAllByRole("radio").map((r) => r.closest("label").textContent)).toEqual(["Turn by turn", "Always", "Signing only"]);
    // Secondary details stay folded away until asked for.
    const moreButton = screen.getByRole("button", { name: "More" });
    expect(moreButton.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("list", { name: "What this device is doing" })).toBeNull();
    more();
    expect(moreButton.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/TalkMotion does not record or keep the sound/)).toBeTruthy();
  });

  it("D-27: a device that never chose starts turn by turn, and nothing is saved until it does", () => {
    open({ flags: { sign_input: true } });
    expect(checkedMode()).toBe("Turn by turn");
    expect(localStorage.getItem(LISTEN_MODE_KEY)).toBeNull();
    more();
    expect(screen.getByText(/Turn by turn: while you sign to the camera/)).toBeTruthy();
  });

  it("D-27: a saved choice wins over the default", () => {
    localStorage.setItem(LISTEN_MODE_KEY, "together");
    open();
    expect(checkedMode()).toBe("Always");
  });

  it("D-27: the other two ways are one tap away, and the choice is kept on the device", () => {
    open();
    mode("Always");
    expect(checkedMode()).toBe("Always");
    expect(localStorage.getItem(LISTEN_MODE_KEY)).toBe("together");
    mode("Signing only");
    expect(localStorage.getItem(LISTEN_MODE_KEY)).toBe("signing_only");
    expect(micLine()).toBe("Microphone: Off: signing only");
  });

  it("D-27: the microphone starts only from the person's tap, never from a mode change", () => {
    const ws = open();
    expect(browserAsr.props.enabled).toBe(false);
    for (const name of ["Always", "Signing only", "Turn by turn", "Always"]) {
      mode(name);
      expect(browserAsr.props.enabled).toBe(false);
    }
    expect(lastListening(ws)).toEqual({ state: "off", reason: "user" });
    // Listening, then signing only, then back: it stays off until asked again.
    listen();
    expect(browserAsr.props.enabled).toBe(true);
    mode("Signing only");
    expect(browserAsr.props.enabled).toBe(false);
    mode("Always");
    expect(browserAsr.props.enabled).toBe(false);
    expect(screen.getByRole("button", { name: "Resume listening" })).toBeTruthy();
  });

  it("listening keeps going across a mode change between the listening ways", () => {
    open();
    listen();
    mode("Always");
    expect(browserAsr.props.enabled).toBe(true);
    mode("Turn by turn");
    expect(browserAsr.props.enabled).toBe(true);
  });

  it("pause and resume, and the server is told", () => {
    const ws = open();
    expect(lastListening(ws)).toEqual({ state: "off", reason: "user" });
    listen();
    expect(browserAsr.props.enabled).toBe(true);
    expect(micLine()).toBe("Microphone: Listening");
    expect(lastListening(ws)).toEqual({ state: "listening" });
    fireEvent.click(screen.getByRole("button", { name: "Pause listening" }));
    expect(browserAsr.props.enabled).toBe(false);
    expect(lastListening(ws)).toEqual({ state: "off", reason: "user" });
    fireEvent.click(screen.getByRole("button", { name: "Resume listening" }));
    expect(browserAsr.props.enabled).toBe(true);

    // Own speech: paused, said, and the server is told.
    act(() => tts.props.onStart({ utterance_id: 9, text: "Can I pay by card?" }));
    expect(browserAsr.props.enabled).toBe(false);
    expect(micLine()).toBe("Microphone: Paused while this device speaks");
    expect(lastListening(ws)).toEqual({ state: "paused", reason: "self_speech" });
  });

  it("turn by turn: listening pauses while the person signs, and comes back by itself", () => {
    const ws = open({ flags: { sign_input: true } });
    listen();
    expect(browserAsr.props.enabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Sign/ }));
    expect(browserAsr.props.enabled).toBe(false);
    expect(micLine()).toBe("Microphone: Paused while you sign");
    expect(more().getByText("Sign panel open, camera off")).toBeTruthy(); // R-4: the panel, not the camera
    expect(lastListening(ws)).toEqual({ state: "paused", reason: "signing" });
    // A late result from before the pause is not sent (AUDIO-INV-06).
    act(() => browserAsr.props.onFinal("mm hmm", 0.4));
    expect(sent(ws, "caption.external")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /^Sign/ }));
    expect(browserAsr.props.enabled).toBe(true);
    expect(lastListening(ws)).toEqual({ state: "listening" });
  });

  it("always: signing and speaking together keeps listening", () => {
    localStorage.setItem(LISTEN_MODE_KEY, "together");
    open({ flags: { sign_input: true } });
    listen();
    fireEvent.click(screen.getByRole("button", { name: /^Sign/ }));
    expect(browserAsr.props.enabled).toBe(true);
    expect(micLine()).toBe("Microphone: Listening");
  });

  it("signing only: nothing listens, even when opened with captions, until the person says so", () => {
    localStorage.setItem(LISTEN_MODE_KEY, "signing_only");
    const ws = open({ startWith: "captions" });
    expect(browserAsr.props.enabled).toBe(false);
    expect(micLine()).toBe("Microphone: Off: signing only");
    expect(lastListening(ws)).toEqual({ state: "off", reason: "signing_only" });
    fireEvent.click(screen.getByRole("button", { name: "Listen in this conversation" }));
    expect(browserAsr.props.enabled).toBe(true);
    expect(lastListening(ws)).toEqual({ state: "listening" });
  });

  it("server recognition: no frames leave a paused microphone, and the microphone closes", () => {
    const ws = open({ serverAsr: true, flags: { sign_input: true } });
    listen();
    act(() => ws.serverSend(env("audio.ready", { provider: "kyutai" })));
    const binary = () => ws.sent.filter((d) => typeof d !== "string").length;
    act(() => mic.props.onFrame(new ArrayBuffer(640)));
    expect(binary()).toBe(1);
    const onFrame = mic.props.onFrame;
    fireEvent.click(screen.getByRole("button", { name: /^Sign/ }));
    expect(mic.props.enabled).toBe(false);
    act(() => onFrame(new ArrayBuffer(640)));
    expect(binary()).toBe(1);
  });

  it("R-3: server recognition keeps the microphone on while this device speaks, and says so", () => {
    const ws = open({ serverAsr: true });
    listen();
    act(() => ws.serverSend(env("audio.ready", { provider: "kyutai" })));
    const binary = () => ws.sent.filter((d) => typeof d !== "string").length;
    act(() => tts.props.onStart({ utterance_id: 9, text: "Can I pay by card?" }));
    expect(mic.props.enabled).toBe(true); // the track stays open (#72)
    expect(micLine()).toBe("Microphone: Paused while this device speaks · Mic still on, sound not sent");
    act(() => mic.props.onFrame(new ArrayBuffer(640)));
    expect(binary()).toBe(0);
    expect(more().getByText(/The microphone is still on, but no sound is sent/)).toBeTruthy();
  });

  it("R-4: 'Camera on' is in the bar while a camera track is live, not while the panel is open", () => {
    open({ flags: { sign_input: true } });
    const bar = () => document.querySelector(".conv-audio-bar");
    fireEvent.click(screen.getByRole("button", { name: /^Sign/ }));
    expect(within(bar()).queryByText("Camera on")).toBeNull();
    const stream = { getVideoTracks: () => [] };
    act(() => cameraStarted(stream));
    expect(within(bar()).getByText("Camera on")).toBeTruthy(); // More is closed
    expect(more().getByText("On")).toBeTruthy();
    act(() => cameraStopped(stream));
    expect(within(bar()).queryByText("Camera on")).toBeNull();
    expect(more().getByText("Sign panel open, camera off")).toBeTruthy();
  });

  it("a browser refusal is shown as blocked, with what to do", () => {
    browserAsr.error = "mic_denied";
    open();
    listen();
    expect(micLine()).toBe("Microphone: Blocked by the browser");
    const bar = document.querySelector(".conv-audio-bar");
    expect(within(bar).getByRole("alert").textContent).toMatch(/Allow it in the browser settings/);
    // The one action turns the request off again, so nothing keeps asking.
    fireEvent.click(screen.getByRole("button", { name: "Stop trying to listen" }));
    expect(browserAsr.props.enabled).toBe(false);
  });

  it("unclear speech is shown, not signed or answered, until the reader decides", async () => {
    localStorage.setItem("tm_conv_their_words", "avatar");
    const ws = open({ llm: true });
    await screen.findByText("avatar");
    act(() => ws.serverSend(final("Hmm.", "uncertain")));
    const caption = captionOf("Hmm.");
    expect(within(caption).getByText(/Speech unclear/)).toBeTruthy();
    expect(within(caption).getByText(/sound rather than words/)).toBeTruthy();
    expect(within(caption).getByText("Heard")).toBeTruthy();
    expect(avatar.props.sentences).toEqual([]);
    await wait(AUTO_SUGGEST_DELAY_MS + 100);
    expect(sent(ws, "draft.request")).toHaveLength(0); // no automatic reply suggestions

    // Accepted speech: signed, with where it came from, and answered as before.
    act(() => ws.serverSend(final("Where is the lift?", "accepted")));
    expect(avatar.props.sentences).toEqual([{ id: nextId - 1, text: "Where is the lift?", how: "heard" }]);
    await wait(AUTO_SUGGEST_DELAY_MS + 100);
    expect(sent(ws, "draft.request")).toHaveLength(1);

    fireEvent.click(within(caption).getByRole("button", { name: "Sign it" }));
    expect(avatar.props.sentences.map((s) => [s.text, s.how])).toEqual([
      ["Hmm.", "confirmed"],
      ["Where is the lift?", "heard"],
    ]);
    expect(within(caption).getByText("You chose to sign the words as heard.")).toBeTruthy();
  });

  it("A3-1: a typed message is signed as their message, not as something heard", async () => {
    localStorage.setItem("tm_conv_their_words", "avatar");
    const ws = open();
    await screen.findByText("avatar");
    const id = nextId++;
    act(() =>
      ws.serverSend(
        env("utterance.final", { id, participant_id: "pat", source: "typed", modality: "typed", text: "Room 4, please.", acceptance: null })
      )
    );
    expect(avatar.props.sentences).toEqual([{ id, text: "Room 4, please.", how: "message" }]);
    act(() => ws.serverSend(final("Where is the lift?", "accepted")));
    expect(avatar.props.sentences.map((s) => [s.text, s.how])).toEqual([
      ["Room 4, please.", "message"],
      ["Where is the lift?", "heard"],
    ]);
  });

  it("fail closed: speech that arrives without an outcome is never signed or answered", async () => {
    localStorage.setItem("tm_conv_their_words", "avatar");
    const ws = open({ llm: true });
    await screen.findByText("avatar");
    act(() => ws.serverSend(final("Where is the lift?", null)));
    const caption = captionOf("Where is the lift?");
    expect(within(caption).getByText(/Speech unclear/)).toBeTruthy();
    expect(within(caption).getByText(/could not run/)).toBeTruthy();
    expect(avatar.props.sentences).toEqual([]);
    await wait(AUTO_SUGGEST_DELAY_MS + 100);
    expect(sent(ws, "draft.request")).toHaveLength(0);
  });

  it("the reader can correct unclear words; heard and corrected words are labelled apart", async () => {
    localStorage.setItem("tm_conv_their_words", "avatar");
    const ws = open();
    await screen.findByText("avatar");
    act(() => ws.serverSend(final("uh", "uncertain")));
    const caption = captionOf("uh");
    fireEvent.click(within(caption).getByRole("button", { name: "Correct the words" }));
    const box = within(caption).getByRole("textbox", { name: "What was said" });
    expect(document.activeElement).toBe(box);
    // R-CORR: before saving, the reader is told where signed words go.
    const note = document.getElementById(box.getAttribute("aria-describedby"));
    expect(note.textContent).toMatch(/sends your words to TalkMotion's sign service and OpenAI/);
    expect(note.textContent).toMatch(/not sent to the other person/);
    fireEvent.change(box, { target: { value: "I need water" } });
    fireEvent.click(within(caption).getByRole("button", { name: "Save and sign" }));
    expect(avatar.props.sentences).toEqual([
      { id: nextId - 1, text: "I need water", how: "corrected", key: `${nextId - 1}:corrected:I need water` },
    ]);
    expect(caption.querySelector(".conv-text").textContent).toBe("uh");
    expect(within(caption).getByText("Heard")).toBeTruthy();
    expect(within(caption).getByText("Your correction")).toBeTruthy();
    expect(within(caption).getByText(/Signed instead of the words heard. Sent to TalkMotion's sign service and OpenAI/)).toBeTruthy();
    expect(within(caption).queryByText(/Kept on this device only/)).toBeNull(); // R-CORR: it was not
    expect(document.activeElement).toBe(within(caption).getByRole("button", { name: "Correct the words" }));
    // Not sent to the other person: nothing on the conversation socket carries it, and the
    // other person's words stay as they were heard (theirWords.test.jsx: the avatar glosses it).
    expect(ws.sentJson().some((m) => JSON.stringify(m).includes("I need water"))).toBe(false);
    expect(caption.querySelector(".conv-text").textContent).toBe("uh");
  });

  it("dismiss folds an unclear line away, keyboard focus follows, and Undo brings it back", () => {
    const ws = open();
    act(() => ws.serverSend(final("Hmm.", "uncertain")));
    const caption = captionOf("Hmm.");
    fireEvent.click(within(caption).getByRole("button", { name: "Dismiss" }));
    expect(within(caption).getByText(/Unclear speech dismissed. Not signed./)).toBeTruthy();
    const undo = within(caption).getByRole("button", { name: "Undo" });
    expect(document.activeElement).toBe(undo);
    expect(within(caption).queryByRole("button", { name: "Correct the words" })).toBeNull();
    fireEvent.click(undo);
    const correct = within(caption).getByRole("button", { name: "Correct the words" });
    expect(document.activeElement).toBe(correct);
  });

  it("only the newest unclear line shows its buttons; older ones are one line with Review", () => {
    const ws = open();
    act(() => ws.serverSend(final("Hmm.", "uncertain")));
    act(() => ws.serverSend(final("uh", "uncertain")));
    const older = captionOf("Hmm.");
    const newer = captionOf("uh");
    expect(within(newer).getByRole("button", { name: "Correct the words" })).toBeTruthy();
    expect(within(older).queryByRole("button", { name: "Correct the words" })).toBeNull();
    // The note sits inside its own caption, never over another one.
    expect(older.querySelector(".conv-unclear").closest(".conv-caption")).toBe(older);
    fireEvent.click(within(older).getByRole("button", { name: "Review" }));
    expect(within(older).getByRole("button", { name: "Correct the words" })).toBeTruthy();
  });

  it("'Ask them to repeat' says a fixed polite request aloud", () => {
    const ws = open();
    act(() => ws.serverSend(final("Hmm.", "uncertain")));
    fireEvent.click(screen.getByRole("button", { name: "Ask them to repeat" }));
    expect(sent(ws, "speak.confirm").at(-1).payload).toMatchObject({
      text: "Sorry, could you say that again?",
      modality: "quick_phrase",
    });
  });

  it("my own unclear speech (the hearing person's phone) is marked, without actions", () => {
    const ws = open({ role: "partner" });
    act(() => ws.serverSend(final("Hmm.", "uncertain", "me")));
    const caption = captionOf("Hmm.");
    expect(within(caption).getByText(/Speech unclear/)).toBeTruthy();
    for (const name of ["Sign it", "Correct the words", "Ask them to repeat", "Dismiss", "Review"]) {
      expect(within(caption).queryByRole("button", { name })).toBeNull();
    }
  });

  it("a sound with no words: the words-in-progress line goes and 'Sound, no words' is shown in the bar", () => {
    const ws = open();
    act(() => ws.serverSend(env("utterance.partial", { participant_id: "pat", text: "haha" })));
    expect(screen.getByText("haha…")).toBeTruthy();
    act(() => ws.serverSend(env("utterance.rejected", { participant_id: "pat", reasons: ["sound_label_only"] })));
    expect(screen.queryByText("haha…")).toBeNull();
    const notice = screen.getByText("Sound, no words (Pat). Nothing was written or signed.");
    expect(notice.closest(".conv-audio-bar")).toBeTruthy();
  });

  it("shows the other phone's microphone state in the bar when it is not listening", () => {
    const ws = open();
    act(() => ws.serverSend(env("listening.state", { participant_id: "pat", state: "paused", reason: "signing" })));
    expect(document.querySelector(".conv-audio-bar__others").textContent).toMatch(/Microphone of Pat: paused while they sign/);
    expect(more().getByText("Microphone of Pat:")).toBeTruthy();
  });
});

describe("connection and status (reviewer A-1, A-2, A-3)", () => {
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
    resetPreferencesForTests();
    localStorage.clear();
    mic.props = browserAsr.props = tts.props = avatar.props = null;
    mic.error = browserAsr.error = null;
  });
  afterEach(() => restore());

  it("hello goes first, says this page knows the listening rules, and that it is not listening yet", () => {
    const ws = open();
    const first = ws.sentJson()[0];
    expect(first.type).toBe("hello");
    expect(first.payload.caps.audio_intent).toBe(1);
    expect(first.payload.listening).toEqual({ state: "off", reason: "user" });
  });

  it("words heard while the connection is down are dropped, and the new hello says signing only", async () => {
    const ws = open();
    listen();
    act(() => ws.serverClose(1006));
    // R-3: the browser's recogniser keeps running; the bar says so, not only "paused".
    expect(micLine()).toBe("Microphone: Paused: no connection · Mic still on, words not sent");
    act(() => browserAsr.props.onFinal("Help me please", 0.9));
    act(() => browserAsr.props.onPartial("Help"));
    mode("Signing only");
    await wait(1100); // first reconnect after 0.5 to 1 s
    const ws2 = FakeWebSocket.instances[1];
    act(() => ws2.serverOpen());
    const frames = ws2.sentJson();
    expect(frames[0].type).toBe("hello");
    expect(frames[0].payload.listening).toEqual({ state: "off", reason: "signing_only" });
    expect(frames.filter((m) => m.type === "caption.external")).toHaveLength(0);
  });

  it("a page the server calls out of date is not reconnected", async () => {
    const ws = open();
    act(() => ws.serverSend(env("error", { code: "client_outdated", message: "This page is out of date. Reload it to keep using this conversation." })));
    act(() => ws.serverClose(4426));
    await wait(1100);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(screen.getByText(/This page is out of date/)).toBeTruthy();
  });

  it("speech recognition erroring shows as not working, not as listening", () => {
    browserAsr.error = "network";
    open();
    listen();
    expect(micLine()).toBe("Microphone: Not working, trying again · Mic still on, words not sent");
    expect(browserAsr.props.enabled).toBe(true); // still retrying; the screen says so
  });

  it("a blocked microphone offers to stop trying, not to pause", () => {
    browserAsr.error = "mic_denied";
    open();
    listen();
    expect(micLine()).toBe("Microphone: Blocked by the browser");
    expect(screen.queryByRole("button", { name: "Pause listening" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop trying to listen" }));
    expect(browserAsr.props.enabled).toBe(false);
  });
});

describe("a browser refusal that arrives after the tap (REVIEW-AUD2 A2-2)", () => {
  // The order a real browser uses: the person taps, the browser asks, and the refusal comes
  // back afterwards. #85 then showed "Microphone: Off" with "Resume listening" and told the
  // other phones off/user, as if the person had chosen it.
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
    resetPreferencesForTests();
    localStorage.clear();
    mic.props = browserAsr.props = tts.props = avatar.props = null;
    mic.error = browserAsr.error = null;
  });
  afterEach(() => restore());

  /** The refusal arrives; a caption from the other phone makes the page render again. */
  function refuse(ws, which = browserAsr) {
    which.error = "mic_denied";
    act(() => ws.serverSend(final("Are you ready?", "accepted")));
  }

  it("browser recognition: shown as blocked with 'Stop trying to listen', not as off by choice", () => {
    const ws = open();
    listen();
    expect(browserAsr.props.enabled).toBe(true);
    refuse(ws);
    expect(micLine()).toBe("Microphone: Blocked by the browser");
    expect(screen.queryByRole("button", { name: /^(Start|Resume) listening$/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Stop trying to listen" })).toBeTruthy();
    // Released: nothing keeps asking the browser.
    expect(browserAsr.props.enabled).toBe(false);
    // The other phones are told off, without "user": the person did not choose it.
    expect(lastListening(ws)).toEqual({ state: "off" });
  });

  it("server recognition: the same", () => {
    const ws = open({ serverAsr: true });
    listen();
    expect(mic.props.enabled).toBe(true);
    refuse(ws, mic);
    expect(micLine()).toBe("Microphone: Blocked by the browser");
    expect(mic.props.enabled).toBe(false);
    expect(lastListening(ws)).toEqual({ state: "off" });
  });

  it("'Stop trying to listen' turns it off by choice; tapping again asks the browser again", () => {
    const ws = open();
    listen();
    refuse(ws);
    fireEvent.click(screen.getByRole("button", { name: "Stop trying to listen" }));
    browserAsr.error = null;
    act(() => ws.serverSend(final("Take your time.", "accepted")));
    expect(micLine()).toBe("Microphone: Off");
    expect(lastListening(ws)).toEqual({ state: "off", reason: "user" });
    listen();
    expect(browserAsr.props.enabled).toBe(true);
  });

  it("with the flag off, R-2 is unchanged: the switch goes off and the reason stays on screen", () => {
    const ws = open({ audioIntent: false });
    fireEvent.click(screen.getByRole("switch", { name: "Listen to speech" }));
    expect(browserAsr.props.enabled).toBe(true);
    refuse(ws);
    expect(screen.getByRole("switch", { name: "Listen to speech" })).not.toBeChecked();
    expect(browserAsr.props.enabled).toBe(false);
    expect(screen.getByText(/Microphone access was blocked/)).toBeTruthy();
    expect(sent(ws, "listening.state")).toHaveLength(0);
  });
});
