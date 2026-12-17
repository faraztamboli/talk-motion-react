import { message } from "antd";
import { readingSeconds } from "../components/accessibility/announcer";
import { showNotice } from "../components/accessibility/notices";

/**
 * Short notices ("Saved.", "We couldn't save that."). They stay long enough to read (Deaf-first
 * WP2: a fixed 2.5 s was too short for longer sentences). With the preferences flag, errors and
 * warnings stay until closed and the person can keep every notice until closed (notices.jsx).
 * Screen readers hear text notices through the app's live regions.
 */
function useMessageApi() {
  const [messageApi, contextHolder] = message.useMessage();

  const showMessage = (type, messageContent, options = {}) => {
    const text = typeof messageContent === "string" || typeof messageContent === "number" ? String(messageContent) : "";
    // Only text can be announced; a React node would be read as "[object Object]".
    showNotice(messageApi, type, messageContent, { fallback: readingSeconds(text, type), announce: true, ...options });
  };

  return { showMessage, contextHolder };
}

export default useMessageApi;
