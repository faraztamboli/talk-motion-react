import React from "react";
import { track } from "./track";

// The replies the app really offers for this question (server reply_safety, TM-INV-002): when it
// recognises a health, money, legal or consent question, it keeps only replies that ask or wait,
// plus sentences quoted from the person's own About me note, labelled. Detection is by keywords,
// so the copy below says it can miss unusual wording.
const SUGGESTIONS = ["Let me check my notes.", "Could you write the medicine name down, please?", "Please give me a moment."];

/* A small, honest mock of the Conversation screen: caption from the hearing speaker,
   suggested replies, a text box, and the only green button on the site. */
function ConversationMock() {
  const [picked, setPicked] = React.useState(null);
  const [text, setText] = React.useState("");
  const [status, setStatus] = React.useState("Nothing is spoken until you tap Speak.");

  const choose = (s) => {
    setPicked(s);
    setText(s);
    setStatus("Draft ready. Nothing is spoken until you tap Speak.");
  };

  const speak = () => {
    if (!text) {
      setStatus("Pick a reply or type one first.");
      return;
    }
    setStatus(`Spoken: "${text}"`);
    track("demo_speak");
  };

  return (
    <div className="convo" aria-label="Example conversation">
      <div className="caption">
        <span className="who">Pharmacist</span>
        <span className="txt">Do you have any allergies to penicillin or other medications?</span>
      </div>
      <div className="chips" role="group" aria-label="Suggested replies">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className="chip"
            aria-pressed={picked === s}
            onClick={() => choose(s)}
          >
            {s}
          </button>
        ))}
      </div>
      <p className="muted">
        For health, money and consent questions, suggestions only ask or wait, or quote your own notes, marked as
        yours. They can miss a question asked in unusual words, so read before you speak.
      </p>
      <label htmlFor="tm-compose" className="muted">
        Or type your reply
      </label>
      <input
        id="tm-compose"
        className="compose"
        type="text"
        value={text}
        placeholder="Type here"
        onChange={(e) => {
          setText(e.target.value);
          setPicked(null);
          setStatus(
            e.target.value
              ? "Draft ready. Nothing is spoken until you tap Speak."
              : "Nothing is spoken until you tap Speak."
          );
        }}
      />
      <button type="button" className="btn speak" onClick={speak} aria-describedby="tm-status">
        Speak
      </button>
      <div className="status" id="tm-status" aria-live="polite">
        {status}
      </div>
    </div>
  );
}

export default ConversationMock;
