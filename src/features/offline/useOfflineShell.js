import { useEffect } from "react";
import { useSelector } from "react-redux";
import { useFlag } from "../../hooks/useFlag";
import { startOfflineShell, stopOfflineShell } from "./shell";

/**
 * Mount once (App). With the flag offline_mode the service worker is registered and given this
 * build's files to keep; without it, whatever an earlier visit installed is removed, but only
 * once the answer is known: not while the account is still being asked, and not when the server
 * could not be reached (then the flag is not known to be off, and removing the kept files would
 * take away the very thing they are for).
 */
export default function useOfflineShell() {
  const on = useFlag("offline_mode");
  const status = useSelector((state) => state.apiAuth?.status);
  useEffect(() => {
    if (on) {
      startOfflineShell();
      return;
    }
    if (status === "authenticated" || status === "unavailable") stopOfflineShell();
  }, [on, status]);
}
