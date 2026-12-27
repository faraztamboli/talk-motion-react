import React, { useContext } from "react";
import PropTypes from "prop-types";
import { ReactReduxContext } from "react-redux";
import { hasStoredSession } from "../../api/http";
import { useFlag } from "../../hooks/useFlag";
import ReportSign from "./ReportSign";

function Behind(props) {
  return useFlag("sign_dictionary") && hasStoredSession() ? <ReportSign {...props} /> : null;
}

/** "Report a wrong sign" beside a library video, for people with the flag and an account. */
export default function LibraryReport({ word, video }) {
  const store = useContext(ReactReduxContext); // shown on its own there is no store, and no flags
  return store ? <Behind word={word} video={video} /> : null;
}

LibraryReport.propTypes = { word: PropTypes.string.isRequired, video: PropTypes.string.isRequired };
