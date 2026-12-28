import { useCallback, useEffect, useRef } from "react";

/**
 * A function that says whether this page is still open. For an answer that may come late: a page the
 * person has left must not take them somewhere, nor keep anything on the device for them. Somebody
 * else may be signed in by then.
 */
export default function useStillHere() {
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return useCallback(() => here.current, []);
}
