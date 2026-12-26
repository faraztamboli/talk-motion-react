import { useEffect, useState } from "react";

/**
 * What the browser says about the network (Deaf-first WP15).
 *
 * `false` is to be believed: the device has no network at all. `true` only means that some
 * network is there, not that TalkMotion can be reached through it (a Wi-Fi without internet says
 * true). So this is used to say "no internet connection" early and in words; whether a
 * conversation is connected is told by its own connection, never by this.
 */
export function readOnline(nav = globalThis.navigator) {
  return !(nav && nav.onLine === false);
}

export default function useOnline() {
  const [online, setOnline] = useState(readOnline);
  useEffect(() => {
    const update = () => setOnline(readOnline());
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    update(); // it may have changed between the first render and now
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}
