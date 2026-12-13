import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { graph } from "../model.js";
import { layout, clampZoom, zoomAt, fit, MIN_ZOOM, MAX_ZOOM } from "../layout.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)));
const FIXTURES = ["empty", "mockup", "mockup-prev", "30-task", "finished", "paused"];

// The world point under a screen point: what must not move while zooming.
const under = (view, p) => ({ x: (p.x - view.x) / view.zoom, y: (p.y - view.y) / view.zoom });
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} != ${b}`);

test("zoom is clamped to 25% and 200%", () => {
  assert.equal(MIN_ZOOM, 0.25);
  assert.equal(MAX_ZOOM, 2);
  assert.equal(clampZoom(0.01), 0.25);
  assert.equal(clampZoom(9), 2);
  assert.equal(clampZoom(1.5), 1.5);
});

test("the point under the pointer stays put while zooming, at the limits too", () => {
  const view = { x: 40, y: -30, zoom: 1 };
  const pointer = { x: 300, y: 200 };
  for (const factor of [1.3, 0.7, 10, 0.001]) {
    const next = zoomAt(view, pointer, factor);
    assert.equal(next.zoom, clampZoom(factor));
    near(under(next, pointer).x, under(view, pointer).x, `x at ${factor}`);
    near(under(next, pointer).y, under(view, pointer).y, `y at ${factor}`);
  }
  const atMax = zoomAt(view, pointer, 10);
  assert.deepEqual(zoomAt(atMax, { x: 5, y: 5 }, 2), atMax);
});

for (const name of FIXTURES) {
  test(`${name}: fit frames the whole bounding box, centred`, () => {
    const { bounds } = layout(graph(load(name)));
    const size = { width: 1400, height: 900 };
    const view = fit(bounds, size);
    for (const n of Object.values(view)) assert.ok(Number.isFinite(n));
    assert.ok(view.zoom >= MIN_ZOOM && view.zoom <= MAX_ZOOM);
    const left = view.x + bounds.x * view.zoom;
    const top = view.y + bounds.y * view.zoom;
    const right = left + bounds.w * view.zoom;
    const bottom = top + bounds.h * view.zoom;
    assert.ok(left >= 0 && top >= 0 && right <= size.width && bottom <= size.height,
      `${left} ${top} ${right} ${bottom}`);
    near(left, size.width - right, "centred across");
    near(top, size.height - bottom, "centred down");
  });
}

test("fit stops at 25% for a run too big to frame, and copes with no size", () => {
  const view = fit({ x: 0, y: 0, w: 1e5, h: 1e5 }, { width: 800, height: 600 });
  assert.equal(view.zoom, MIN_ZOOM);
  for (const n of Object.values(fit({ x: 0, y: 0, w: 10, h: 10 }, { width: 0, height: 0 }))) {
    assert.ok(Number.isFinite(n));
  }
});
