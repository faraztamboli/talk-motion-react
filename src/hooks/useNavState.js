import { useLocation } from "react-router-dom";
import items, { selectedSidebarKey } from "../data/sidebarNav";

/**
 * Router state for links into a video or course page: remembers which sidebar item is
 * highlighted here, so the sidebar keeps it highlighted there (see SHARED_PAGES in
 * src/data/sidebarNav.jsx). Passing it on again carries it through, e.g. My classrooms →
 * classroom → course → lesson all keep "My classrooms" highlighted.
 *
 *   const navState = useNavState();
 *   <Link to={href} state={navState}>   navigate(href, { state: navState })
 */
export default function useNavState() {
  const { pathname, search, state } = useLocation();
  // Every item, whatever the flags: the sidebar ignores a key it isn't showing.
  const key = selectedSidebarKey(items, pathname, search, state?.navFrom);
  return key ? { navFrom: key } : undefined;
}
