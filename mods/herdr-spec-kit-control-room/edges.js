// Edge paths as straight horizontal and vertical segments, so moving dashes can be animated
// natively along each. Pure.

import { GAP } from "./layout.js";

export const DASH = { on: 6, off: 5 };
export const PILL = { w: 72, h: 18 };

/** From the right side of `from` to the left side of `to` (boxes of layout()), elbowing in the gap
 *  just before `to`. `start` is the distance along the path where a segment begins; `pill` is the
 *  centre of a dashed edge's label. */
export function edgePath(from, to) {
  const x1 = from.x + from.w;
  const y1 = from.y + from.h / 2;
  const x2 = to.x;
  const y2 = to.y + to.h / 2;
  const bend = x2 - GAP.x / 2;
  const points = y1 === y2 ? [[x1, y1], [x2, y2]] : [[x1, y1], [bend, y1], [bend, y2], [x2, y2]];
  let length = 0;
  const segments = points.slice(1).map(([bx, by], i) => {
    const [ax, ay] = points[i];
    const segment = { x1: ax, y1: ay, x2: bx, y2: by, start: length, length: Math.abs(bx - ax) + Math.abs(by - ay) };
    length += segment.length;
    return segment;
  });
  const pill = y1 === y2 ? { x: (x1 + x2) / 2, y: y1 } : { x: bend, y: (y1 + y2) / 2 };
  return { points, segments, length, pill };
}

/** The screen rectangle of one straight segment drawn `thickness` wide in a view {x, y, zoom}: a
 *  strip that the view draws its line in (and can clip moving dashes to). */
export function segmentRect({ x1, y1, x2, y2 }, view, thickness) {
  const left = view.x + Math.min(x1, x2) * view.zoom - thickness / 2;
  const top = view.y + Math.min(y1, y2) * view.zoom - thickness / 2;
  return {
    x: left,
    y: top,
    w: Math.abs(x2 - x1) * view.zoom + thickness,
    h: Math.abs(y2 - y1) * view.zoom + thickness,
    vertical: x1 === x2,
  };
}

/** At time `t` (ms), how far along the path the first dash starts, at `speed` px/s. It grows with
 *  time, so dashes flow toward the dependent. A segment's own offset is (phase - start) mod period. */
export function dashPhase(t, speed = 20) {
  return ((t * speed) / 1000) % (DASH.on + DASH.off);
}

/** How far before its source a path is stroked at `phase`, so its dashes are spaced from the
 *  dependent: edges into one task then share them where they run together, and they move toward it
 *  as `phase` grows. */
export function lead(length, phase = 0) {
  const period = DASH.on + DASH.off;
  return (period - ((length + phase) % period)) % period;
}

/** The screen points of an edge's stroke in a view {x, y, zoom}. It starts `lead` early, along its
 *  level first segment, where the source box covers it. */
export function strokePoints({ points, length }, view, phase = 0) {
  return points.map(([x, y], i) => ({
    x: view.x + (i ? x : x - lead(length, phase)) * view.zoom,
    y: view.y + y * view.zoom,
  }));
}
