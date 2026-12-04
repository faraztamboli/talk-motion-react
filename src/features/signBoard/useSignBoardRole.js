import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useGetSignBoardAccessQuery } from "./signBoardApi";

const UNTIL_ANSWERED_MS = 15 * 1000;
const AFTER_ANSWER_MS = 10 * 60 * 1000;

/**
 * The signed-in person's role on the "Signs to record" board ("admin", "expert" or null), for the
 * menu. Asked once signed in; asked again every 15 s until the server has answered (the connection
 * may still be starting), then every 10 minutes (an admin may add someone while they're here).
 */
export default function useSignBoardRole() {
  const signedIn = useSelector((state) => Boolean(state.login?.isLoggedIn));
  const [answered, setAnswered] = useState(false);
  const { data } = useGetSignBoardAccessQuery(undefined, {
    skip: !signedIn,
    pollingInterval: answered ? AFTER_ANSWER_MS : UNTIL_ANSWERED_MS,
  });
  useEffect(() => {
    if (data) setAnswered(true);
  }, [data]);
  return signedIn ? data?.role || null : null;
}
