import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { graph, diff, matchRun } from "../model.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)));
const FIXTURES = ["empty", "mockup", "mockup-prev", "30-task", "finished", "paused"];
const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
const keys = (o) => Object.keys(o).sort();

test("every fixture is a full v 1 report", () => {
  const full = load("mockup");
  for (const name of FIXTURES) {
    const r = load(name);
    assert.equal(r.v, 1, name);
    assert.deepEqual(keys(r), keys(full), name);
    assert.deepEqual(keys(r.run), keys(full.run), name);
    for (const t of r.tasks) assert.deepEqual(keys(t), keys(full.tasks[0]), `${name} ${t.id}`);
    for (const g of r.groups) assert.deepEqual(keys(g), keys(full.groups[0]), name);
  }
});

test("the 30-task fixture has every status and 12 or more edges into running tasks", () => {
  const r = load("30-task");
  assert.equal(r.tasks.length, 30);
  assert.deepEqual([...new Set(r.tasks.map((t) => t.status))].sort(),
    ["accepted", "blocked", "done", "pending", "running", "waiting"]);
  assert.ok(graph(r).edges.filter((e) => e.animated).length >= 12);
});

test("the mockup's headings, status lines, colours and group label", () => {
  const g = graph(load("mockup"));
  const nodes = byId(g.nodes);
  assert.deepEqual(g.nodes.map((n) => [n.heading, n.status, n.color]), [
    ["T1 · haiku:low", "done ✓ ($0.02)", "teal"],
    ["T2 · sonnet:medium", "merged + verified ✓", "teal"],
    ["T3 · haiku:low", "done ✓ ($0.03)", "teal"],
    ["T4 · sonnet:high", "pending", "slate"],
  ]);
  assert.equal(nodes.T1.worker, "W1");
  assert.deepEqual(g.groups, [{ worker: "W1", label: "worker W1 · demo-W1 & PR #87", members: ["T1", "T2"] }]);
  assert.equal(g.unsupported, false);
});

test("a group label omits the parts that are null", () => {
  const r = load("mockup");
  r.groups[0].worktree = null;
  r.groups[0].pr_number = null;
  assert.equal(graph(r).groups[0].label, "worker W1");
});

test("dashed edges carry their pill", () => {
  const edges = byId(graph(load("mockup")).edges);
  assert.deepEqual(keys(edges), ["T1>T3", "T2>T4", "T3>T4"]);
  assert.deepEqual([edges["T2>T4"].from, edges["T2>T4"].to], ["T2", "T4"]);
  assert.deepEqual([edges["T2>T4"].dashed, edges["T2>T4"].label], [true, "@verified"]);
  assert.deepEqual([edges["T3>T4"].dashed, edges["T3>T4"].label], [false, null]);
});

test("running counts from started; waiting, blocked and failed have their colours", () => {
  const r = load("30-task");
  const now = Date.parse("2026-01-05T10:22:05Z");
  const nodes = byId(graph(r, { now }).nodes);
  assert.deepEqual([nodes.T7.status, nodes.T7.color], ["running 2m5s", "cyan"]);
  assert.deepEqual([nodes.T12.status, nodes.T12.color], ["waiting", "dim"]);
  assert.deepEqual([nodes.T13.status, nodes.T13.color], ["blocked", "amber"]);
  assert.deepEqual([nodes.T14.status, nodes.T14.color], ["blocked", "red"]);
});

test("diff marks T4 unlocked and its two edges lit", () => {
  const prev = load("mockup-prev");
  const next = load("mockup");
  const d = diff(prev, next);
  assert.deepEqual(d, { changed: ["T3"], unlocked: ["T4"], lit: ["T2>T4", "T3>T4"] });
  const g = graph(next, d);
  assert.equal(byId(g.nodes).T4.status, "unlocked!");
  assert.deepEqual(g.edges.filter((e) => e.lit && e.animated).map((e) => e.id), ["T2>T4", "T3>T4"]);
  assert.deepEqual(diff(next, next), { changed: [], unlocked: [], lit: [] });
  assert.deepEqual(diff(null, next), { changed: [], unlocked: [], lit: [] });
});

test("unlocked! needs both the flag and every need met", () => {
  const nodes = byId(graph(load("mockup-prev"), { unlocked: ["T4"] }).nodes);
  assert.equal(nodes.T4.status, "pending");
});

test("a report with another version is unsupported", () => {
  const g = graph({ ...load("mockup"), v: 2 });
  assert.deepEqual(g, { nodes: [], groups: [], edges: [], unsupported: true });
});

const run = (key, extra = {}) => ({
  key, tasks_file: `/w/${key}/plans/${key}-tasks.md`, repos: [], worktrees: [], terms: [],
  coordinator: { term: null }, live: true, changed_at: "2026-01-05T10:00:00Z", finished_at: null, ...extra,
});
const space = { tabs: [{ id: "tab1" }] };
const terminals = [{ address: "t1" }, { address: "t2" }, { address: "t9" }];
const panes = [
  { terminal: "t1", tab: "tab1", cwd: "/w/c/src" },
  { terminal: null, tab: "tab1", cwd: null },
  { terminal: "t2", tab: "tab1", cwd: "/elsewhere" },
  { terminal: "t9", tab: "other", cwd: "/w/other" },
];
const match = (runs) => matchRun(space, runs, terminals, panes)?.key ?? null;

test("matchRun tries the coordinator, then terms, then folders", () => {
  const a = run("a", { coordinator: { term: "t2" } });
  const b = run("b", { terms: ["t1"] });
  const c = run("c");
  assert.equal(match([c, b, a]), "a");
  assert.equal(match([c, b]), "b");
  assert.equal(match([c]), "c");
});

test("matchRun matches the spec folder, a repo or a worktree, and only this space's panes", () => {
  assert.equal(match([run("x", { repos: ["/w/c"] })]), "x");
  assert.equal(match([run("x", { worktrees: ["/elsewhere"] })]), "x");
  assert.equal(match([run("x", { repos: ["/w/c/sr"] })]), null);
  assert.equal(match([run("other", { coordinator: { term: "t9" }, terms: ["t9"] })]), null);
  assert.equal(match([]), null);
});

test("among several matches the latest changed live run wins, then the latest finished", () => {
  const at = (key, live, changed_at, finished_at = null) =>
    run(key, { terms: ["t1"], live, changed_at, finished_at });
  const old = at("old", true, "2026-01-05T10:00:00Z");
  const recent = at("recent", true, "2026-01-05T11:00:00Z");
  const done = at("done", false, "2026-01-05T12:00:00Z", "2026-01-05T12:00:00Z");
  const earlier = at("earlier", false, "2026-01-05T13:00:00Z", "2026-01-05T09:00:00Z");
  assert.equal(match([done, old, recent]), "recent");
  assert.equal(match([earlier, done]), "done");
});
