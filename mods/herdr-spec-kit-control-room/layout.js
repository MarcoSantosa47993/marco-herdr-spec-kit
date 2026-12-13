// Where the boxes and group frames go: left to right by dependency depth, one horizontal band per
// worker group (so members stay together and frames never overlap) and one for the other tasks. Pure.

export const BOX = { w: 180, h: 56 };
export const GAP = { x: 96, y: 24 };
const PAD = 14;
const LABEL = 22;

/** {id: column}, 0 for a task with no prerequisite, else one past its deepest prerequisite. */
function columns(graph) {
  const needs = new Map(graph.nodes.map((n) => [n.id, []]));
  for (const e of graph.edges) if (needs.has(e.from)) needs.get(e.to)?.push(e.from);
  const depth = new Map();
  const visit = (id) => {
    if (!depth.has(id)) {
      depth.set(id, 0); // ends a cycle
      depth.set(id, Math.max(0, ...needs.get(id).map((from) => visit(from) + 1)));
    }
    return depth.get(id);
  };
  graph.nodes.forEach((n) => visit(n.id));
  return depth;
}

/** {boxes: {id: {x, y, w, h}}, groups: [{worker, label, members, x, y, w, h}], bounds: {x, y, w, h}} */
export function layout(graph) {
  const column = columns(graph);
  const bands = new Map(); // worker (null: no group) -> its tasks, in task order
  for (const n of graph.nodes) {
    if (!bands.has(n.worker)) bands.set(n.worker, []);
    bands.get(n.worker).push(n.id);
  }
  const boxes = {};
  const groups = [];
  let top = 0;
  for (const [worker, ids] of bands) {
    const group = graph.groups.find((g) => g.worker === worker);
    const first = top + PAD + LABEL;
    const rows = new Map(); // column -> tasks placed in it
    for (const id of ids) {
      const c = column.get(id);
      const row = rows.get(c) ?? 0;
      rows.set(c, row + 1);
      boxes[id] = { x: PAD + c * (BOX.w + GAP.x), y: first + row * (BOX.h + GAP.y), ...BOX };
    }
    const bottom = first + Math.max(...rows.values()) * (BOX.h + GAP.y) - GAP.y + PAD;
    if (group) {
      const xs = ids.map((id) => boxes[id].x);
      const x = Math.min(...xs) - PAD;
      groups.push({ ...group, x, y: top, w: Math.max(...xs) + BOX.w + PAD - x, h: bottom - top });
    }
    top = bottom + GAP.y;
  }
  const all = [...Object.values(boxes), ...groups];
  const bounds = {
    x: 0,
    y: 0,
    w: Math.max(0, ...all.map((r) => r.x + r.w)),
    h: Math.max(0, ...all.map((r) => r.y + r.h)),
  };
  return { boxes, groups, bounds };
}
