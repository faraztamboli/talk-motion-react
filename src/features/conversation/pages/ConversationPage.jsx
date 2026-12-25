import React from "react";
import { useLocation, useParams } from "react-router-dom";
import ConversationView from "../components/ConversationView";
import { getAccessToken } from "../../../api/http";
import { situationOf } from "../presets";

/** /conversation/:conversationId for a signed-in participant. */
export default function ConversationPage() {
  const { conversationId } = useParams();
  const location = useLocation();
  return (
    <ConversationView
      key={conversationId}
      conversationId={conversationId}
      getToken={getAccessToken}
      initialShare={location.state}
      startWith={location.state?.startWith || null}
      // WP12: the situation this conversation was started for on this device (kept on the device;
      // the page it came from carries it too, for a browser that keeps nothing).
      situation={situationOf(conversationId) || location.state?.situation || null}
    />
  );
}
