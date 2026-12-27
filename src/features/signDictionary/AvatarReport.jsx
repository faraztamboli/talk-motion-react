import React, { useContext } from "react";
import PropTypes from "prop-types";
import { ReactReduxContext } from "react-redux";
import { hasStoredSession } from "../../api/http";
import { useFlag } from "../../hooks/useFlag";
import ReportSign from "./ReportSign";

function Behind() {
  return useFlag("sign_dictionary") && hasStoredSession() ? <ReportSign /> : null;
}

/**
 * "Report a wrong sign" beside a signing avatar, for people with the flag and an account. Not in a
 * private conversation: the report keeps the word, and nothing of a private conversation is kept.
 */
export default function AvatarReport({ privateMode = false }) {
  const store = useContext(ReactReduxContext); // a panel shown on its own has no store, and no flags
  return store && !privateMode ? <Behind /> : null;
}

AvatarReport.propTypes = { privateMode: PropTypes.bool };
