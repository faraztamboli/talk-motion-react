/**
 * Sizes for Show text (Deaf-first WP8). In px on purpose: the words are sized to the screen, as
 * large as fits, not to the reading size the person chose for the rest of the app.
 */
export const MIN_SIZE = 24;
export const MAX_SIZE = 480;
/** The longest text the box takes. */
export const SHOW_TEXT_MAX_LENGTH = 2000;
const STEP = 1.2;

/**
 * The largest whole size from `min` to `max` at which `fits(size)` is true. `fits` must be true
 * for every size below one that fits. When even `min` does not fit, `min`: the words are never
 * made smaller than that, the screen scrolls instead.
 */
export function largestFit(fits, min = MIN_SIZE, max = MAX_SIZE) {
  if (!fits(min)) return min;
  let low = min;
  let high = max;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** One press of Bigger (+1) or Smaller (-1), from the size on the screen now. */
export function stepSize(size, direction) {
  const next = direction > 0 ? size * STEP : size / STEP;
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(next)));
}
