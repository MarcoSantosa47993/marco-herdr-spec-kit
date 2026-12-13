import { test } from "node:test";
import assert from "node:assert/strict";
import { edgePath, segmentRect, dashPhase, DASH, PILL } from "../edges.js";
import { BOX, GAP } from "../layout.js";

const box = (column, y) => ({ x: column * (BOX.w + GAP.x), y, w: BOX.w, h: BOX.h });
const mid = BOX.h / 2;

test("a level edge is one segment from the right side to the left side", () => {
  const p = edgePath(box(0, 0), box(1, 0));
  assert.deepEqual(p.points, [[BOX.w, mid], [BOX.w + GAP.x, mid]]);
  assert.deepEqual(p.segments, [{ x1: BOX.w, y1: mid, x2: BOX.w + GAP.x, y2: mid, start: 0, length: GAP.x }]);
});

test("otherwise it elbows in the gap before the dependent, in straight segments", () => {
  const from = box(0, 0);
  const to = box(2, 100);
  const p = edgePath(from, to);
  const bend = to.x - GAP.x / 2;
  assert.deepEqual(p.points, [[BOX.w, mid], [bend, mid], [bend, 100 + mid], [to.x, 100 + mid]]);
  assert.deepEqual(p.segments.map((s) => s.length), [bend - BOX.w, 100, GAP.x / 2]);
  assert.deepEqual(p.segments.map((s) => s.start), [0, bend - BOX.w, bend - BOX.w + 100]);
  assert.equal(p.length, bend - BOX.w + 100 + GAP.x / 2);
});

test("the pill sits on the elbow, or mid-way along a level edge, clear of both boxes", () => {
  assert.deepEqual(edgePath(box(0, 0), box(1, 100)).pill, { x: BOX.w + GAP.x / 2, y: 50 + mid });
  assert.deepEqual(edgePath(box(0, 0), box(1, 0)).pill, { x: BOX.w + GAP.x / 2, y: mid });
  assert.ok(PILL.w < GAP.x);
});

test("the dash phase grows with time, so dashes flow toward the dependent", () => {
  const period = DASH.on + DASH.off;
  assert.equal(dashPhase(0, 20), 0);
  assert.equal(dashPhase(100, 20), 2);
  assert.equal(dashPhase(1000, 20), 20 % period);
  assert.ok(dashPhase(123456789, 20) < period);
});

test("a segment's strip covers its line at any zoom and pan", () => {
  const view = { x: 10, y: 20, zoom: 2 };
  assert.deepEqual(segmentRect({ x1: 0, y1: 50, x2: 100, y2: 50 }, view, 4),
    { x: 8, y: 118, w: 204, h: 4, vertical: false });
  assert.deepEqual(segmentRect({ x1: 30, y1: 90, x2: 30, y2: 40 }, view, 4),
    { x: 68, y: 98, w: 4, h: 104, vertical: true });
});
