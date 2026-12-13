// An `hsk report` (schema v 1) as graph data. Pure: no herdr or gpui-kit, so node --test covers it.

export const MOD = "herdr-spec-kit-control-room";

const DONE = ["done", "accepted"];
const FAILED = ["fail", "timeout", "exit"];

const money = (dollars) => `$${dollars.toFixed(2)}`;
const elapsed = (from, now) => {
  const s = Math.max(0, Math.floor((now - Date.parse(from)) / 1000));
  return `${Math.floor(s / 60)}m${s % 60}s`;
};
const unmet = (task) => task.needs.some((n) => !n.met);
const edgeId = (need, task) => `${need.id}>${task.id}`;

function statusLine(task, now, unlocked) {
  if (DONE.includes(task.status)) {
    if (task.merged && task.verified) return "merged + verified ✓";
    return task.cost == null ? "done ✓" : `done ✓ (${money(task.cost)})`;
  }
  if (task.status === "running" && task.started) return `running ${elapsed(task.started, now)}`;
  if (task.status === "pending" && unlocked.has(task.id) && !unmet(task)) return "unlocked!";
  return task.status;
}

function color(task) {
  if (DONE.includes(task.status)) return "teal";
  if (task.status === "running") return "cyan";
  if (task.status === "waiting") return "dim";
  if (task.status === "blocked") return FAILED.includes(task.attempts.at(-1)?.result) ? "red" : "amber";
  return "slate";
}

function node(task, now, unlocked) {
  const agent = [task.tier, task.effort].filter(Boolean).join(":");
  const status = statusLine(task, now, unlocked);
  const cost = task.cost == null ? null : money(task.cost);
  return {
    id: task.id,
    heading: [task.id, agent].filter(Boolean).join(" · "),
    status,
    cost: cost && !status.includes(cost) ? cost : null,
    color: color(task),
    worker: task.worker,
    task,
  };
}

function group(g, tasks) {
  const folder = g.worktree?.replace(/\/+$/, "").split("/").at(-1);
  let label = [`worker ${g.worker}`, folder].filter(Boolean).join(" · ");
  if (g.pr_number != null) label += ` & PR #${g.pr_number}`;
  return { worker: g.worker, label, members: tasks.filter((t) => t.worker === g.worker).map((t) => t.id) };
}

/** {nodes, groups, edges, unsupported}. `unlocked` and `lit` are the ids diff() returned, for as long
 *  as the view flags them; `costs` are what costsAt() says to show while counting; `now` is in ms. */
export function graph(report, { now = Date.now(), unlocked = [], lit = [], costs = {} } = {}) {
  if (report.v !== 1) return { nodes: [], groups: [], edges: [], unsupported: true };
  const flagged = new Set(unlocked);
  const shining = new Set(lit);
  const tasks = new Map(report.tasks.map((t) => [t.id, t]));
  const edges = report.tasks.flatMap((task) =>
    task.needs.filter((n) => tasks.has(n.id)).map((need) => {
      const id = edgeId(need, task);
      return {
        id,
        from: need.id,
        to: task.id,
        dashed: need.at != null,
        label: need.at == null ? null : `@${need.at}`,
        met: need.met,
        lit: shining.has(id),
        animated: task.status === "running" || shining.has(id),
      };
    }));
  return {
    nodes: report.tasks.map((t) => node(t.id in costs ? { ...t, cost: costs[t.id] } : t, now, flagged)),
    groups: report.groups.map((g) => group(g, report.tasks)),
    edges,
    unsupported: false,
  };
}

/** What happened between two reports: {changed: task ids, unlocked: task ids, lit: edge ids}. */
export function diff(prev, next) {
  const out = { changed: [], unlocked: [], lit: [] };
  if (prev?.v !== 1 || next?.v !== 1) return out;
  const before = new Map(prev.tasks.map((t) => [t.id, t]));
  for (const task of next.tasks) {
    const old = before.get(task.id);
    if (!old) continue;
    if (old.status !== task.status) out.changed.push(task.id);
    const was = new Map(old.needs.map((n) => [edgeId(n, task), n.met]));
    const met = task.needs.filter((n) => n.met && was.get(edgeId(n, task)) === false);
    out.lit.push(...met.map((n) => edgeId(n, task)));
    if (met.length && task.status === "pending" && !unmet(task)) out.unlocked.push(task.id);
  }
  return out;
}

// ---- motion: the times are all in ms, and passed in

export const FLAG_MS = 5000;
export const COUNT_MS = 600;

/** The flags still held at `now`, plus what diff() just found, each for 5 s from then. */
export function hold(held, { unlocked, lit }, now) {
  const keep = (was = {}, ids) => Object.fromEntries([
    ...Object.entries(was).filter(([, until]) => until > now),
    ...ids.map((id) => [id, now + FLAG_MS]),
  ]);
  return { unlocked: keep(held?.unlocked, unlocked), lit: keep(held?.lit, lit) };
}

/** {unlocked: task ids, lit: edge ids} as graph() takes them. */
export function heldFlags(held, now) {
  const ids = (map = {}) => Object.keys(map).filter((id) => map[id] > now);
  return { unlocked: ids(held?.unlocked), lit: ids(held?.lit) };
}

/** From `from` to `to` over COUNT_MS, `elapsed` ms in. */
export function countUp(from, to, elapsed) {
  const t = Math.max(0, elapsed / COUNT_MS);
  return t < 1 ? from + (to - from) * t : to;
}

/** {task id: {from, to, at}}: the cost counts running after report `prev` became `next`. */
export function recount(counts, prev, next, now) {
  const before = new Map((prev?.tasks ?? []).map((t) => [t.id, t]));
  const out = {};
  for (const task of next.tasks ?? []) {
    const old = before.get(task.id);
    if (!old || task.cost == null) continue;
    const count = counts[task.id];
    if (old.cost !== task.cost) {
      const from = count ? countUp(count.from, count.to, now - count.at) : old.cost ?? 0;
      out[task.id] = { from, to: task.cost, at: now };
    } else if (count) out[task.id] = count;
  }
  return out;
}

/** {task id: cost to show} for the counts not yet done; empty once all are. */
export function costsAt(counts, now) {
  return Object.fromEntries(Object.entries(counts)
    .filter(([, c]) => now - c.at < COUNT_MS)
    .map(([id, c]) => [id, countUp(c.from, c.to, now - c.at)]));
}

/** A box's two colour layers: {base, over, top}, `over` showing while `top`. A new colour goes to
 *  the side that is hidden, so only `over`'s opacity has to change, which GPUI can ease. */
export function crossfade(layers, color) {
  if (!layers) return { base: color, over: color, top: false };
  if ((layers.top ? layers.over : layers.base) === color) return layers;
  return layers.top
    ? { base: color, over: layers.over, top: false }
    : { base: layers.base, over: color, top: true };
}

const inside = (path, folder) => path === folder || path.startsWith(`${folder}/`);
const parent = (path) => path.slice(0, path.lastIndexOf("/"));
const latest = (runs, key) => runs.reduce((a, b) => ((b[key] ?? "") > (a[key] ?? "") ? b : a));

/** The run a space shows, or null: a live one, else its last finished one. `terminals` and `panes`
 *  are shaped like Herdr's. Spaces on another machine have no run. */
export function matchRun(space, runs, terminals, panes) {
  if (space.machine) return null;
  const tabs = new Set(space.tabs.map((t) => t.id));
  const mine = panes.filter((p) => tabs.has(p.tab));
  const live = new Set(terminals.map((t) => t.address));
  const here = new Set(mine.map((p) => p.terminal).filter((t) => live.has(t)));
  const cwds = mine.map((p) => p.cwd).filter(Boolean);
  const folders = (run) => [parent(parent(run.tasks_file)), ...run.repos, ...run.worktrees].filter(Boolean);
  const rules = [
    (run) => here.has(run.coordinator?.term),
    (run) => run.terms.some((t) => here.has(t)),
    (run) => folders(run).some((f) => cwds.some((c) => inside(c, f))),
  ];
  const pools = [
    [runs.filter((r) => r.live), "changed_at"],
    [runs.filter((r) => !r.live && r.finished_at), "finished_at"],
  ];
  for (const [pool, when] of pools) {
    for (const rule of rules) {
      const found = pool.filter(rule);
      if (found.length) return latest(found, when);
    }
  }
  return null;
}

/** The switcher's entries: the live runs other than the one shown. */
export function others(runs, shown) {
  return runs.filter((r) => r.live && r.tasks_file !== shown)
    .map((r) => ({ tasks_file: r.tasks_file, label: r.title || r.key, needs_you: r.needs_you }));
}

/** "2h ago", for an ISO time and `now` in ms. */
export function timeAgo(iso, now) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

/** Whether this copy's tab is the shown one. `tab` is the shown tab, `own` the tab this copy opened
 *  in (null if unknown). A copy docked by a layout has no pane in panes(), so it counts as shown. */
export function tabShown(panes, tab, own) {
  const tabs = panes.filter((p) => p.mod === MOD).map((p) => p.tab);
  if (!tabs.length) return true;
  if (tabs.includes(own) ? tab !== own : !tabs.includes(tab)) return false;
  return !panes.some((p) => p.tab === tab && p.zoomed && p.mod !== MOD);
}
