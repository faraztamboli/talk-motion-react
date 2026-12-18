import { message } from "antd";
import { announce, readingSeconds } from "../components/accessibility/announcer";

/**
 * Short notices ("Saved.", "We couldn't save that."). They stay long enough to read (Deaf-first
 * WP2: a fixed 2.5 s was too short for longer sentences) and pause while the pointer is over them.
 * Screen readers hear text notices through the app's live regions.
 */
function useMessageApi() {
  const [messageApi, contextHolder] = message.useMessage();

  const showMessage = (type, messageContent) => {
    const text = typeof messageContent === "string" || typeof messageContent === "number" ? String(messageContent) : "";
    messageApi.open({ type, content: messageContent, duration: readingSeconds(text, type) });
    // Only text can be announced; a React node would be read as "[object Object]".
    if (text) announce(text, type === "error" ? "assertive" : "polite");
  };

  return { showMessage, contextHolder };
}

export default useMessageApi;
