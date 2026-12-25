import React from "react";

/** The card as other people read it: sentences only, in the order every copy of it uses. */
export default function PassCard({ sections }) {
  return (
    <article className="tm-pass-card" aria-label={sections.title}>
      <h2 className="tm-pass-card__title">{sections.title}</h2>
      {sections.name && <p className="tm-pass-card__name">{sections.name}</p>}
      {sections.methods.length > 0 && (
        <>
          <h3 className="tm-pass-card__heading">{sections.methodsTitle}</h3>
          <ul className="tm-pass-card__list">
            {sections.methods.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      {sections.requests.length > 0 && (
        <>
          <h3 className="tm-pass-card__heading">{sections.requestsTitle}</h3>
          <ul className="tm-pass-card__list">
            {sections.requests.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      {sections.lines.map((line, index) => (
        // eslint-disable-next-line react/no-array-index-key
        <p className="tm-pass-card__line" key={`${index}:${line}`}>
          {line}
        </p>
      ))}
    </article>
  );
}