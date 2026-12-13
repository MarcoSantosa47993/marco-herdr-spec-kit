import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sentence, needsRows, rowKey, pruneSent, deliver, NOT_RUNNING } from "../model.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)));
const FILE = "/tmp/example/demo/plans/demo-tasks.md";
const at = (minute) => `2026-01-05T10:${minute}:00Z`;
const task = (id, more = {}) => ({ id, pr_number: null, term: null, status: "running", ...more });
const need = (kind, id, since, more = {}) =>
  ({ kind, task: id, pr: null, question: null, since, ...more });
const report = (more = {}) => ({
  v: 1,
  run: { coordinator: { term: "t1", window_open: true } },
  tasks: [task("T1", { pr_number: 87 }), task("T2", { term: "t2" }), task("T3")],
  needs_you: [],
  ...more,
});
const TERMINALS = [{ address: "t1" }, { address: "t2" }];
const rows = (r, { terminals = TERMINALS, sent } = {}) =>
  needsRows(r, { terminals, sent, file: FILE });
// Herdr's terminals() with t2 reporting `status`, since minute `since`.
const reporting = (status, since = null, address = "t2") => [{ address: "t1" },
  { address, state: "live", status, status_ms: since == null ? null : Date.parse(at(since)) }];

test("each button's sentence, character for character", () => {
  assert.equal(sentence({ kind: "merge", task: "T3", pr_number: 87 }), "Merge T3's PR #87.");
  assert.equal(sentence({ kind: "fix", task: "T3" }),
    "T3: send the code-review findings back to the worker and fix them.");
  assert.equal(sentence({ kind: "answer", task: "T3" }, "use sqlite"), "Answer for T3: use sqlite");
  assert.equal(sentence({ kind: "resume", task: null }), "Resume the run.");
});

test("an answer is trimmed, and an empty one sends nothing", () => {
  const item = { kind: "answer", task: "T3" };
  assert.equal(sentence(item, "  yes \n"), "Answer for T3: yes");
  for (const text of ["", "   ", "\n\t", undefined]) assert.equal(sentence(item, text), null);
});

test("Show agent has no sentence, nor does a merge with no PR number", () => {
  assert.equal(sentence({ kind: "show", task: "T3" }), null);
  assert.equal(sentence({ kind: "merge", task: "T3", pr_number: null }), null);
});

test("rows are oldest first, with the task's PR number", () => {
  const r = report({ needs_you: [
    need("answer", "T3", at(20), { question: "Which store?" }),
    need("merge", "T1", at(10)),
    need("resume", null, at(30)),
  ] });
  const { rows: out } = rows(r);
  assert.deepEqual(out.map((x) => [x.kind, x.button]),
    [["merge", "Merge"], ["answer", "Answer"], ["resume", "Resume"]]);
  assert.equal(sentence(out[0]), "Merge T1's PR #87.");
  assert.deepEqual(out.map((x) => x.text), [
    "T1 · PR #87 is ready to merge",
    "T3 asks: Which store?",
    "The run is paused",
  ]);
  assert.equal(out[1].key, rowKey(FILE, out[1]));
});

test("a blocked agent the report does not list adds a Show agent row, by age", () => {
  // A worker is a sub-agent with no pane: it is in terminals(), and never in agents().
  const r = report({ needs_you: [need("merge", "T1", at(10)), need("fix", "T3", at(30))] });
  const { rows: out } = rows(r, { terminals: reporting("blocked", 20) });
  assert.deepEqual(out.map((x) => x.kind), ["merge", "show", "fix"]);
  assert.deepEqual([out[1].task, out[1].term, out[1].button], ["T2", "t2", "Show agent"]);
});

test("no Show agent row for a listed task, another status, or an unknown terminal", () => {
  const listed = report({ needs_you: [need("answer", "T2", at(10))] });
  const blocked = reporting("blocked");
  assert.deepEqual(rows(listed, { terminals: blocked }).rows.map((x) => x.kind), ["answer"]);
  assert.deepEqual(rows(report(), { terminals: reporting("working") }).rows, []);
  assert.deepEqual(rows(report(), { terminals: reporting("blocked", null, "t9") }).rows, []);
  const ended = [{ address: "t2", state: "finished", status: "blocked" }];
  assert.deepEqual(rows(report(), { terminals: ended }).rows, []);
});

test("tasks sharing a terminal make one Show agent row, for the running one", () => {
  const r = report({
    tasks: [task("T1", { term: "t2", status: "done" }), task("T2", { term: "t2" })],
    needs_you: [need("merge", "T1", at(10))],
  });
  assert.deepEqual(rows(r, { terminals: reporting("blocked") }).rows.map((x) => [x.kind, x.task]),
    [["merge", "T1"], ["show", "T2"]]);
});

test("the coordinator is live only with an open window and a known terminal", () => {
  const closed = report({ run: { coordinator: { term: "t1", window_open: false } } });
  const none = report({ run: { coordinator: { term: null, window_open: true } } });
  assert.equal(rows(report()).live, true);
  assert.equal(rows(closed).live, false);
  assert.equal(rows(none).live, false);
  assert.equal(rows(report(), { terminals: [{ address: "t2" }] }).live, false);
});

test("not live: everything but Show agent is disabled, with the tooltip, and still listed", () => {
  const r = report({ needs_you: ["merge", "fix", "answer", "resume"]
    .map((kind, i) => need(kind, kind === "resume" ? null : "T1", at(10 + i))) });
  const gone = reporting("blocked", 20).slice(1); // the coordinator's t1 is not there
  const { rows: out } = rows(r, { terminals: gone });
  assert.deepEqual(out.map((x) => [x.kind, x.disabled]),
    [["merge", true], ["fix", true], ["answer", true], ["resume", true], ["show", false]]);
  assert.equal(NOT_RUNNING, "Start the coordinator to act on this run.");
  assert.deepEqual(out.map((x) => x.tooltip),
    [NOT_RUNNING, NOT_RUNNING, NOT_RUNNING, NOT_RUNNING, null]);
  assert.ok(rows(r).rows.every((x) => !x.disabled && x.tooltip == null));
});

test("paused.json with no live coordinator: Resume is disabled", () => {
  const { live, rows: out } = rows(load("paused"), { terminals: [] });
  assert.equal(live, false);
  assert.deepEqual(out.map((x) => [x.kind, x.disabled]), [["resume", true]]);
});

test("another schema version has no rows", () => {
  assert.deepEqual(rows({ v: 2 }).rows, []);
  assert.deepEqual(rows(null).rows, []);
});

test("a sent row is disabled until the report drops its item", () => {
  const r = report({ needs_you: [need("merge", "T1", at(10))] });
  const key = rowKey(FILE, r.needs_you[0]);
  const other = rowKey("/tmp/other-tasks.md", r.needs_you[0]);
  const sent = { [key]: { at: 1 }, [other]: { at: 2 } };
  const [row] = rows(r, { sent }).rows;
  assert.deepEqual([row.sent.at, row.disabled, row.tooltip], [1, true, null]);
  // A later report with a new time is the same item.
  const later = [need("merge", "T1", at(40))];
  assert.deepEqual(pruneSent(sent, FILE, later), sent);
  assert.deepEqual(pruneSent(sent, FILE, []), { [other]: { at: 2 } });
});

test("a send in flight disables its row; a failed one stays enabled with the error", () => {
  const r = report({ needs_you: [need("fix", "T1", at(10))] });
  const key = rowKey(FILE, r.needs_you[0]);
  assert.equal(rows(r, { sent: { [key]: { pending: true } } }).rows[0].disabled, true);
  const [failed] = rows(r, { sent: { [key]: { error: "blocked" } } }).rows;
  assert.deepEqual([failed.disabled, failed.sent.error], [false, "blocked"]);
});

test("deliver sends the sentence to the terminal as one argument after --", async () => {
  const calls = [];
  const hc = async (args) => { calls.push(args); return { code: 0, stdout: "", stderr: "" }; };
  assert.deepEqual(await deliver(hc, "t1", "Resume the run.", () => 5), { at: 5 });
  assert.deepEqual(calls, [["send", "t1", "--", "Resume the run."]]);
});

test("deliver returns the error of a non-zero exit or a rejected send", async () => {
  const exit = async () => ({ code: 1, stdout: "", stderr: "warning\nterminal is blocked\n" });
  const quiet = async () => ({ code: 3, stdout: "", stderr: "" });
  const reject = async () => { throw new Error("timed out"); };
  assert.deepEqual(await deliver(exit, "t1", "x"), { error: "terminal is blocked" });
  assert.deepEqual(await deliver(quiet, "t1", "x"), { error: "hc send exited 3" });
  assert.deepEqual(await deliver(reject, "t1", "x"), { error: "timed out" });
});
