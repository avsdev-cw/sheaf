// pacing.js: how long to wait before redoing slow work after an edit.
//
// Redrawing the preview or rechecking the spelling after every pause in
// typing is fine for a short note and ruinous for a long document. Instead of
// a fixed delay, the wait grows with what the last run cost, so the more
// expensive the work, the less often it interrupts typing.

/** Redraw soon for small documents, but never wait longer than this. */
export const MAXIMUM_DELAY_MS = 5000;

/**
 * The delay to use before the next run, given how long the last one took.
 *
 * The result is `factor` times the last cost, kept between `minimum` and
 * `maximum`. An unknown or invalid cost gives the minimum.
 */
export function delayAfter(
  lastCostMs,
  { minimum, factor = 4, maximum = MAXIMUM_DELAY_MS },
) {
  if (!Number.isFinite(lastCostMs) || lastCostMs <= 0) {
    return minimum;
  }

  return Math.min(maximum, Math.max(minimum, lastCostMs * factor));
}
