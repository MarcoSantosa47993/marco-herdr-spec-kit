import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chips, graph } from "../model.js";
import { layout, BOX, CHIP } from "../layout.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)));
const task = (name, id) => load(name).tasks.find((t) => t.id === id);
const texts = (t) => chips(t).map((c) => c.text);
const attempt = (over) => ({ tier: "haiku", effort: "low", result: null, cost: null,
  started: "2026-01-05T10:01:00Z", ended: null, triage: null, ...over });
const clock = (iso) => new Date(iso).toTimeString().slice(0, 5);

test("a climb up the ladder reads oldest first, with cost and triage class", () => {
  assert.deepEqual(texts(task("30-task", "T4")),
    ["haiku:low ✗ $0.02", "haiku:med ✗ $0.04 capability", "sonnet:med ✓ $0.11"]);
});

test("a timeout, an exit, a running and an unsettled attempt", () => {
  const t = { attempts: [attempt({ result: "timeout" }), attempt({ result: "exit", effort: "xhigh" }),
    attempt({ effort: "max" }), attempt({ result: "blocked", effort: "high", cost: 0 }),
    attempt({ result: "running", effort: null })] };
  assert.deepEqual(texts(t),
    ["haiku:low ◷", "haiku:xhigh ⎋", "haiku:max", "haiku:high $0.00", "haiku"]);
  assert.deepEqual(chips(t).map((c) => c.running), [false, false, false, false, true]);
});

test("a tooltip says when the attempt started and how long it took", () => {
  const started = "2026-01-05T10:01:00Z";
  const now = Date.parse("2026-01-05T10:05:30Z");
  const tips = (over) => chips({ attempts: [attempt(over)] }, now)[0].tip;
  assert.equal(tips({ result: "pass", ended: "2026-01-05T10:04:00Z" }), `started ${clock(started)} · took 3m0s`);
  assert.equal(tips({ result: "running" }), `started ${clock(started)} · running 4m30s`);
  assert.equal(tips({}), `started ${clock(started)}`);
  assert.equal(tips({ started: null }), "start time unknown");
});

test("a task with no attempts has no trail", () => {
  assert.deepEqual(chips({ attempts: [] }), []);
});

test("a box grows with its trail, and its neighbours move down", () => {
  const g = graph(load("30-task"));
  const { boxes } = layout(g);
  assert.equal(boxes.T4.h, BOX.h + 3 * CHIP.h + CHIP.pad);
  assert.equal(boxes.T1.h, BOX.h + CHIP.h + CHIP.pad);
  const bare = g.nodes.find((n) => !n.chips.length);
  assert.equal(boxes[bare.id].h, BOX.h);
});
