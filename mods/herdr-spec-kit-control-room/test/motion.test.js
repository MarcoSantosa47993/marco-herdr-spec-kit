import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dashPhase, lead, strokePoints, edgePath, DASH } from "../edges.js";
import { BOX, GAP } from "../layout.js";
import {
  graph, diff, hold, heldFlags, recount, costsAt, countUp, crossfade, FLAG_MS, COUNT_MS,
} from "../model.js";

const PERIOD = DASH.on + DASH.off;
const mod = (n) => ((n % PERIOD) + PERIOD) % PERIOD;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)));

// Where the dashes of a `length` long edge start, as distances from its source box.
const dashStarts = (length, phase) => {
  const out = [];
  for (let s = -lead(length, phase); s < length; s += PERIOD) if (s >= 0) out.push(s);
  return out;
};

test("dashes move toward the dependent as time passes", () => {
  for (const t of [0, 40, 333, 1700]) {
    const before = dashPhase(t);
    const after = dashPhase(t + 100); // 2 px further at 20 px/s
    close(mod(dashStarts(200, after)[0] - dashStarts(200, before)[0]), 2);
  }
});

test("edges into one task share their dashes where they run together", () => {
  for (const phase of [0, 3.5, 10]) {
    for (const length of [96, 137, 420]) {
      for (const s of dashStarts(length, phase)) close(mod(length - s), mod(-phase));
    }
  }
});

test("a stroke starts `lead` early, behind its source box, at any pan and zoom", () => {
  const box = (column, y) => ({ x: column * (BOX.w + GAP.x), y, w: BOX.w, h: BOX.h });
  const path = edgePath(box(0, 0), box(1, 100));
  const view = { x: 10, y: 20, zoom: 2 };
  const [first, ...rest] = strokePoints(path, view, 4);
  const early = lead(path.length, 4);
  assert.ok(early >= 0 && early < PERIOD && early < BOX.w);
  close(first.x, 10 + (path.points[0][0] - early) * 2);
  close(first.y, 20 + path.points[0][1] * 2);
  assert.deepEqual(rest, path.points.slice(1).map(([x, y]) => ({ x: 10 + x * 2, y: 20 + y * 2 })));
});

test("edges into a running task and just-met edges are the animated ones", () => {
  const animated = (g) => g.edges.filter((e) => e.animated).map((e) => e.id);
  const prev = fixture("mockup-prev");
  const next = fixture("mockup");
  assert.deepEqual(animated(graph(prev)), ["T1>T3"]); // T3 is running
  assert.deepEqual(animated(graph(next)), []);
  assert.deepEqual(animated(graph(next, diff(prev, next))), ["T2>T4", "T3>T4"]);
});

test("unlocked! and lit edges last 5 s, whatever later reports say", () => {
  const prev = fixture("mockup-prev");
  const next = fixture("mockup");
  let held = hold(undefined, diff(prev, next), 1000);
  held = hold(held, diff(next, next), 3000); // the next poll finds nothing new
  const flags = heldFlags(held, 1000 + FLAG_MS - 1);
  assert.deepEqual(flags, { unlocked: ["T4"], lit: ["T2>T4", "T3>T4"] });
  assert.equal(graph(next, flags).nodes.at(-1).status, "unlocked!");
  assert.deepEqual(heldFlags(held, 1000 + FLAG_MS), { unlocked: [], lit: [] });
  assert.equal(FLAG_MS, 5000);
});

test("a count reaches the new value and never passes it", () => {
  for (const [from, to] of [[0, 0.11], [0.02, 1.5], [2, 1]]) {
    let last = from;
    for (let ms = 0; ms <= COUNT_MS + 100; ms += 7) {
      const value = countUp(from, to, ms);
      assert.ok((value - last) * (to - from) >= 0, "goes one way");
      assert.ok((to - value) * (to - from) >= 0, "never overshoots");
      last = value;
    }
    assert.equal(countUp(from, to, COUNT_MS), to);
    assert.equal(countUp(from, to, -5), from);
  }
});

test("a changed cost counts from what the box shows, and the count ends", () => {
  const report = (cost) => ({ v: 1, groups: [], tasks: [{ id: "T1", status: "running", needs: [], cost }] });
  let counts = recount({}, report(null), report(1), 0);
  assert.equal(costsAt(counts, 0).T1, 0);
  const halfway = costsAt(counts, COUNT_MS / 2).T1;
  assert.equal(halfway, 0.5);
  counts = recount(counts, report(1), report(1), COUNT_MS / 2); // unchanged: carries on
  assert.equal(costsAt(counts, COUNT_MS / 2).T1, halfway);
  counts = recount(counts, report(1), report(2), COUNT_MS / 2); // changed: from where it is
  assert.equal(costsAt(counts, COUNT_MS / 2).T1, halfway);
  assert.deepEqual(costsAt(counts, COUNT_MS * 2), {});
  assert.deepEqual(recount({}, null, report(1), 0), {}); // a first read just shows it
  assert.equal(graph(report(2), { costs: { T1: 0.25 } }).nodes[0].cost, "$0.25");
});

test("a new colour goes to the hidden layer, so its opacity can ease it in", () => {
  const first = crossfade(undefined, "cyan");
  assert.deepEqual(first, { base: "cyan", over: "cyan", top: false });
  assert.equal(crossfade(first, "cyan"), first);
  const done = crossfade(first, "teal");
  assert.deepEqual(done, { base: "cyan", over: "teal", top: true }); // over fades in
  assert.deepEqual(crossfade(done, "red"), { base: "red", over: "teal", top: false }); // and out
});
