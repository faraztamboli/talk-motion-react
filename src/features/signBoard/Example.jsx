import React from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { excerpt } from "./boardLogic";

/** A caption where the word is said, the word highlighted, and the video it comes from. */
export default function Example({ example, words, link = true }) {
  const { before, match, after } = excerpt(example.text, words);
  return (
    <blockquote className="tm-board-example">
      <span>
        “{before}
        {match && <mark>{match}</mark>}
        {after}”
      </span>
      {example.title && (
        <cite>
          {link ? (
            <Link to={`/video-subtitles/library/${example.recording_id}`} target="_blank" rel="noreferrer">
              {example.title}
            </Link>
          ) : (
            example.title
          )}
        </cite>
      )}
    </blockquote>
  );
}

Example.propTypes = {
  example: PropTypes.shape({ text: PropTypes.string, title: PropTypes.string, recording_id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]) })
    .isRequired,
  words: PropTypes.arrayOf(PropTypes.string),
  link: PropTypes.bool,
};
