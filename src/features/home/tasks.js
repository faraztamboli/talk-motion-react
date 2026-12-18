/**
 * What people can do from Home, in plain words. One card per goal, not per feature.
 * The cards come from the feature registry (src/features/registry/features.js, the `home`
 * entry of each feature), so Home, the menus and search describe a feature the same way.
 * A card whose feature flag is off is hidden (see src/config/flags.js).
 */
import { FEATURES, homeTasks } from "../registry/features";

const EVERY_FLAG = Object.fromEntries(FEATURES.filter((f) => f.flag).map((f) => [f.flag, true]));

/** Every Home card, whatever the flags. */
export const HOME_TASKS = homeTasks(EVERY_FLAG);

export function visibleTasks(flags = {}) {
  return homeTasks(flags);
}
