// scrollsync.js: the arithmetic behind synchronised scrolling.
//
// The editor and the preview are different heights, so a position in one is
// found in the other through *anchors*: pairs of a source line and the
// pixel offset where that line is drawn. Between two anchors the position is
// interpolated. Both panes also agree on where the *end* is, so that
// scrolling one to the bottom scrolls the other to the bottom too.
//
// Nothing here touches the page, so it is tested on its own.

/**
 * Tidies a list of `{ line, top }` anchors: in document order, each one
 * further down than the one before (both in line and in pixels). The first
 * anchor is moved to the very top, because whatever is above the first
 * block (padding) belongs to it.
 */
export function cleanAnchors(anchors) {
  const result = [];

  for (const anchor of anchors) {
    const previous = result[result.length - 1];
    const isFurtherOn =
      !previous ||
      (anchor.line > previous.line && anchor.top >= previous.top);

    if (isFurtherOn) {
      result.push({ line: anchor.line, top: anchor.top });
    }
  }

  if (result.length > 0) {
    result[0].top = 0;
  }

  return result;
}

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

/** The (fractional) source line drawn at pixel offset `top`. */
export function topToLine(anchors, top) {
  if (anchors.length === 0) {
    return 0;
  }

  if (top <= anchors[0].top) {
    return anchors[0].line;
  }

  let index = 0;

  while (index < anchors.length - 2 && anchors[index + 1].top <= top) {
    index++;
  }

  const from = anchors[index];
  const to = anchors[index + 1] ?? from;
  const span = Math.max(to.top - from.top, 1);
  const fraction = clamp((top - from.top) / span, 0, 1);

  return from.line + fraction * (to.line - from.line);
}

/** The pixel offset at which a (fractional) source line is drawn. */
export function lineToTop(anchors, line) {
  if (anchors.length === 0) {
    return 0;
  }

  if (line <= anchors[0].line) {
    return anchors[0].top;
  }

  let index = 0;

  while (index < anchors.length - 2 && anchors[index + 1].line <= line) {
    index++;
  }

  const from = anchors[index];
  const to = anchors[index + 1] ?? from;
  const span = Math.max(to.line - from.line, 1);
  const fraction = clamp((line - from.line) / span, 0, 1);

  return from.top + fraction * (to.top - from.top);
}

/** Where the final stretch of scrolling starts being pulled to the end. */
const END_ZONE_START = 0.8;

/**
 * Nudges a scroll target towards the very bottom as the other pane nears
 * its own bottom, so that both arrive together. `ratio` is how far the
 * other pane has scrolled (0 to 1); `maximum` is this pane's furthest
 * scroll position. Far from the end it changes nothing.
 */
export function easeToEnd(top, ratio, maximum) {
  if (ratio <= END_ZONE_START) {
    return top;
  }

  const progress = (ratio - END_ZONE_START) / (1 - END_ZONE_START);
  const smooth = progress * progress * (3 - 2 * progress);

  return top + (maximum - top) * smooth;
}

/** How far a pane has scrolled, from 0 (top) to 1 (bottom). */
export function scrollRatio(scrollTop, maximum) {
  return maximum <= 0 ? 0 : clamp(scrollTop / maximum, 0, 1);
}
