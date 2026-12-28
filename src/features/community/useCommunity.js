import { useCallback, useEffect, useRef, useState } from "react";
import { getMe } from "./api";
import { useReason } from "./words";

/**
 * What a community page needs: who the person is here, the page's own data, and one way to do
 * something, read everything again and say how it went. `read(me)` is only asked for a member.
 */
export default function useCommunity(read) {
  const reason = useReason();
  const [me, setMe] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [said, setSaid] = useState("");
  const titleRef = useRef(null);
  const turn = useRef(0);

  const load = useCallback(async () => {
    turn.current += 1;
    const mine = turn.current;
    try {
      const who = await getMe();
      const got = who.name ? await read(who) : null;
      if (mine !== turn.current) return true; // a newer reading is under way, and its answer counts
      setMe(who);
      setData(got);
      setError(null);
      return true;
    } catch (err) {
      if (mine === turn.current) setError(reason(err));
      return false;
    }
  }, [read, reason]);
  useEffect(() => {
    load();
    return () => {
      turn.current += 1;
    };
  }, [load]);

  /** Whatever the answer, everything is read again: somebody else may have changed it meanwhile. */
  const act = useCallback(
    async (work, done) => {
      setSaid("");
      let problem = null;
      try {
        await work();
      } catch (err) {
        problem = reason(err);
      }
      const read = await load();
      if (problem) setError(problem);
      else if (read) setSaid(done);
      titleRef.current?.focus();
      return !problem;
    },
    [load, reason]
  );
  return { me, data, setData, error, setError, said, setSaid, load, act, titleRef };
}
