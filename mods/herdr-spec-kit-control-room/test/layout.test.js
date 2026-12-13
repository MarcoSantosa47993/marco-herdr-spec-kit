import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { graph } from "../model.js";
import { layout, BOX } from "../layout.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)));
const FIXTURES = ["empty", "mockup", "mockup-prev", "30-task", "finished", "paused"];

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const encloses = (f, b) => f.x < b.x && f.y < b.y && f.x + f.w > b.x + b.w && f.y + f.h > b.y + b.h;
const pairs = (list) => list.flatMap((a, i) => list.slice(i + 1).map((b) => [a, b]));

for (const name of FIXTURES) {
  test(`${name}: no overlaps, groups enclose their tasks, depth order`, () => {
    const g = graph(load(name));
    const { boxes, groups, bounds } = layout(g);
    assert.deepEqual(Object.keys(boxes).sort(), g.nodes.map((n) => n.id).sort());
    for (const [a, b] of pairs(Object.values(boxes))) assert.ok(!overlaps(a, b));
    for (const [a, b] of pairs(groups)) assert.ok(!overlaps(a, b), `${a.label} / ${b.label}`);
    assert.equal(groups.length, g.groups.length);
    for (const frame of groups) {
      for (const n of g.nodes) {
        const member = frame.members.includes(n.id);
        assert.equal(member ? encloses(frame, boxes[n.id]) : !overlaps(frame, boxes[n.id]), true,
          `${frame.label} ${n.id}`);
      }
      // Room for the label above the highest member.
      const top = Math.min(...frame.members.map((id) => boxes[id].y));
      assert.ok(top - frame.y >= 24);
    }
    for (const e of g.edges) assert.ok(boxes[e.from].x + BOX.w < boxes[e.to].x, e.id);
    for (const r of [...Object.values(boxes), ...groups]) {
      assert.ok(r.x >= bounds.x && r.y >= bounds.y);
      assert.ok(r.x + r.w <= bounds.x + bounds.w && r.y + r.h <= bounds.y + bounds.h);
    }
  });
}

test("the mockup reads left to right by depth", () => {
  const { boxes } = layout(graph(load("mockup")));
  assert.equal(boxes.T2.x, boxes.T1.x); // neither has a prerequisite
  assert.ok(boxes.T2.y > boxes.T1.y);
  assert.ok(boxes.T3.x > boxes.T1.x);
  assert.ok(boxes.T4.x > boxes.T3.x);
});

test("a dependency cycle or an unknown prerequisite still lays out", () => {
  const nodes = [{ id: "T1", worker: null }, { id: "T2", worker: null }];
  const edges = [{ from: "T1", to: "T2" }, { from: "T2", to: "T1" }, { from: "T9", to: "T1" }];
  assert.equal(Object.keys(layout({ nodes, edges, groups: [] }).boxes).length, 2);
});
