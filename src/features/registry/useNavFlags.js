import { useMemo } from "react";
import { useSelector } from "react-redux";
import { useFlags } from "../../hooks/useFlag";
import { accountFlags } from "../../data/sidebarNav";
import useSignBoardRole from "../signBoard/useSignBoardRole";

/**
 * Everything that decides whether a feature can be opened: feature flags, the API account's
 * locations and admin role, and a sign board role. The same inputs the sidebar uses, so the
 * launcher never offers what the menu would hide.
 */
export default function useNavFlags() {
  const flags = useFlags();
  const apiUser = useSelector((state) => state.apiAuth?.user);
  const signBoard = Boolean(useSignBoardRole());
  return useMemo(() => ({ ...flags, ...accountFlags(apiUser), sign_board: signBoard }), [flags, apiUser, signBoard]);
}
