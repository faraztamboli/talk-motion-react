/**
 * Who may watch a video (Deaf-first WP21, flag `video_visibility`).
 *
 *   private    only the owner, and people who were given access by name or bought it
 *   classroom  also everyone a course with the video is shared with (what every video without a
 *              choice has always meant)
 *   link       also anyone signed in who has the link
 *   public     everyone; listed in the library
 *
 * The server decides (server/talkmotion/video_visibility.py); nothing here protects anything.
 */
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { hasRpc } from "../../../api/rpc";
import { useFlag } from "../../../hooks/useFlag";

export const VISIBILITIES = ["private", "classroom", "link", "public"];

const SECRET = /^[A-Za-z0-9-]{22,64}$/;

/** Whether the connected server knows the four choices, links and filters. */
export const serverSupportsVisibility = () => hasRpc("setVideoRecordingVisibility");

/** Whether to offer the four choices here. Opening a link does not depend on this. */
export function useVisibilityChoices() {
  const on = useFlag("video_visibility");
  return on && serverSupportsVisibility();
}

/**
 * The address to give someone. The secret is behind the "#": a browser does not send that part to
 * any web server, so it is not in a server's log.
 */
export function linkAddress(recordingId, secret, origin = globalThis.location?.origin || "") {
  return `${origin}/video-subtitles/library/${recordingId}#link=${secret}`;
}

const secretIn = (text) => (SECRET.test(text || "") ? text : null);
const inHash = (hash) => secretIn(new URLSearchParams(String(hash || "").replace(/^#/, "")).get("link"));

/** The secret of the link this page was opened with, or null. */
export function linkSecret(location) {
  return inHash(location?.hash) || secretIn(location?.state?.videoLink);
}

/**
 * The same for a page. The secret is taken out of the address at once and kept with this entry of
 * the browser's history, so it survives a reload, but scripts of other sites on this page (the
 * YouTube player) are not given an address that opens the video.
 */
export function useLinkSecret() {
  const location = useLocation();
  const navigate = useNavigate();
  const secret = linkSecret(location);
  const shown = Boolean(inHash(location.hash));
  useEffect(() => {
    if (!shown) return;
    navigate(
      { pathname: location.pathname, search: location.search },
      { replace: true, state: { ...location.state, videoLink: secret } }
    );
  }, [shown, secret]);
  return secret;
}
