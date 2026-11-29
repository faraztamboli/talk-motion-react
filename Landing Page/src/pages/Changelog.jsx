import React from "react";
import { Link } from "react-router-dom";
import Header from "../components/Header";
import Footer from "../components/Footer";
import MetaDecorator from "../components/HOCs/MetaDecorator";
import { changelogPageDetails } from "../data/pageDetails";
import { Section } from "../components/marketing/Sections";
import "../marketing.css";

/* Monthly. Newest first. "What people told us" only quotes feedback that arrived through
   /feedback, with names only when the person ticked "You may thank me by name". */
const ENTRIES = [
  {
    month: "November 2026",
    told: [],
    changed: [
      "Learn signs at home: everyday signs for families with a Deaf child, in short daily practice. Watch the sign at normal or half speed, sign along with your own camera (nothing is recorded), and say how it went. Signs you know come back less often.",
      "Understand a letter or form: take a photo of a letter, bill, form or label, or paste its text, and read it in plain English with what to do and by when. Tap a word to see its sign, where we have one. We do not keep the photo or the text.",
      "Phrases: things you say often, said with one tap during a conversation. They work in private mode too. Save your own under Speaking for me.",
      "Suggested replies now appear by themselves after the other person speaks. You can turn this off, or choose to have a suggestion said as soon as you tap it.",
      "About me: an optional note, such as your name or an allergy, that suggested replies can use when you turn that on. The privacy policy says where it goes.",
      "We rewrote this website. It no longer promises translation or sign recognition that does not exist, and every claim we make is listed on the Open build page.",
      "Every conversation now reminds both people to ask for a qualified interpreter for health, legal or money matters, with a one-tap request that you still confirm before it is spoken.",
      "You can choose the voice your replies are spoken in.",
      "On a shared phone, captions now name the other person instead of calling every line \"You\". You can type who you are talking to, such as \"Pharmacist\".",
      "My conversations: save any transcript as a text file, or delete it.",
      "Pharmacies and clinics: a location's admin adds and removes staff, and reads a monthly summary that counts conversations and never includes what was said.",
      "A feedback page, and a \"Report a problem\" link inside every conversation.",
      "We count visits to this website without cookies, and our visit counter does not store IP addresses.",
      "Private mode for pharmacies and clinics, on by default: what is said stays on our servers and the phones in the conversation, and its words are deleted 15 minutes after it ends.",
      "The older Translator page now waits for you to tap Speak before it says a recognized sign. You can turn on Speak automatically if you prefer.",
      "A new privacy policy that says exactly what we collect, who else handles it, and for how long.",
    ],
  },
  {
    month: "Earlier in 2026",
    told: [],
    changed: [
      "Conversation Mode: live captions of the hearing person, suggested replies, and a natural voice that speaks only what you confirm.",
      "Plain-language captions for anyone who prefers shorter sentences.",
      "Tap a word in a caption to see a sign video, where we have one.",
      "Captioned lessons: a teacher speaks, and students read live captions on their own screens.",
    ],
  },
];

function Changelog(props) {
  const { title, description } = changelogPageDetails;
  return (
    <>
      <MetaDecorator title={title} description={description} />
      <Header md={props.md} />
      <main className="tm">
        <Section
          eyebrow="Changelog"
          title="What you told us, and what we changed"
          lede="Every month, in plain words. If you think something here is wrong, tell us and we will correct it."
        >
          <div className="log">
            {ENTRIES.map((e) => (
              <article key={e.month} className="log-entry">
                <h3>{e.month}</h3>
                <h4 className="eyebrow">What people told us</h4>
                {e.told.length ? (
                  <ul className="list">
                    {e.told.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">
                    Nothing yet. The <Link to="/feedback">feedback page</Link> opened this month. When people write to
                    us, what they said goes here, with their name only if they agreed.
                  </p>
                )}
                <h4 className="eyebrow">What we changed</h4>
                <ul className="list">
                  {e.changed.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </Section>
      </main>
      <Footer />
    </>
  );
}

export default Changelog;
