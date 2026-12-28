import React, { useCallback, useState } from "react";
import PropTypes from "prop-types";
import { Navigate, useParams } from "react-router-dom";
import ConversationView from "../components/ConversationView";
import { loadGuestSession } from "../guestSession";

/**
 * The pass is read once, when the page opens. The conversation forgets it as soon as the host removes
 * this person, and the page has to stay then: it is what tells them (REVIEW-R97, P1). A reload finds
 * no pass and goes to the join page.
 */
function Guest({ conversationId }) {
  const [token] = useState(() => loadGuestSession(conversationId)?.participant_token);
  const getToken = useCallback(() => token, [token]);

  if (!token) return <Navigate to="/join" replace />;
  return <ConversationView conversationId={conversationId} getToken={getToken} guest />;
}

Guest.propTypes = { conversationId: PropTypes.string.isRequired };

/** /join/live/:conversationId for someone who joined by code. */
export default function GuestConversationPage() {
  const { conversationId } = useParams();
  return <Guest key={conversationId} conversationId={conversationId} />;
}
