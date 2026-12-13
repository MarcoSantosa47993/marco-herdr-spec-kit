// The control room: one herdr-spec-kit run as a dependency graph, in a Herdr tab. It only reads,
// through `hsk runs` and `hsk report`. `hsk mod install` links this folder into Herdr.
//
// Props: {tasks_file} shows that run, else the newest live one. {fixture, fixture_prev?} draws a
// report from a JSON file instead (screenshots).

import { View, div, PathBuilder } from "gpui-kit";
import { v_flex } from "gpui-base";
import {
  exec, readTextFile, home, window as appWindow, checking, theme, settings, fonts, panes, focused,
  props,
} from "herdr";
import { MOD, graph, diff, pickRun, tabShown } from "./model.js";
import { layout, BOX, fit, zoomAt } from "./layout.js";
import { edgePath, segmentRect, DASH, PILL } from "./edges.js";

const EVERY = 2000;
const NO_FLAGS = { changed: [], unlocked: [], lit: [] };

// The graph in site/index.html. Boxes are dark cards in any theme.
const SITE = {
  box: "#070a11", panel: "#0f1624", line: "#25344f", edge: "#374d73", fg: "#f4f7fb", dim: "#94a7c2",
  teal: "#2dd4bf", sky: "#7dd3fc", group: "#fbbf240a",
};
// A box's [border, fill] by model colour: the site's status tints, already blended onto SITE.box.
const STATUS = {
  teal: [SITE.teal, "#0a1c21"],
  cyan: [SITE.sky, "#121c26"],
  dim: [SITE.dim, "#11151d"],
  amber: ["#fbbf24", "#1f1c13"],
  red: ["#fb7185", "#22151e"],
  slate: [SITE.edge, SITE.box],
};
const VERIFIED_FILL = "#0d282b";

// Herdr's zoom: event positions and sizes are window px, styles are px before the zoom.
const unzoom = (p) => {
  const z = Number(settings().zoom) || 1;
  return { x: p.x / z, y: p.y / z };
};

const block = (x, y, w, h) => div().absolute().left(x).top(y).w(w).h(h);

const line = (text, size, color, z) => div().w_full().truncate().text_size(size * z)
  .line_height(`${size * 1.4 * z}px`).text_color(color).child(text);

export default class ControlRoom extends View {
  init(_props, cx) {
    // A tab's props come from props(), not from init's argument.
    const given = props() ?? {};
    this.report = null;
    this.flags = NO_FLAGS;
    this.message = null;
    this.manual = null; // the view after a pan or zoom; null follows fit
    this.size = null;
    this.drag = null;
    this.font = fonts().includes("IBM Plex Mono") ? "IBM Plex Mono" : settings().font_family;
    this.tasksFile = given.tasks_file ?? null;
    this.picked = null;
    this.reading = false;
    if (checking()) return;
    if (given.fixture) {
      cx.spawn((cx) => this.play(given.fixture, given.fixture_prev, cx));
      return;
    }
    const tab = focused()?.tab;
    this.tab = panes().some((p) => p.mod === MOD && p.tab === tab) ? tab : null;
    cx.timer.every(EVERY, (cx) => this.poll(cx));
    this.poll(cx);
  }

  // ---- reading

  onScreen() {
    return Boolean(appWindow()?.visible) && tabShown(panes(), focused()?.tab, this.tab);
  }

  poll(cx) {
    if (this.reading || !this.onScreen()) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      try {
        await this.read();
      } catch (e) {
        this.message = String(e?.message ?? e);
      }
      this.reading = false;
      cx.notify();
    });
  }

  async read() {
    const kit = await readTextFile(`${home()}/.config/herdr-app/data/${MOD}/kit.json`);
    if (kit == null) {
      this.message = "Run hsk mod install";
      return;
    }
    const { python, hsk } = JSON.parse(kit);
    const ask = async (...args) => {
      const r = await exec(python, [hsk, ...args]);
      if (r.code !== 0) {
        throw new Error(r.stderr.trim().split("\n").at(-1) || `hsk ${args[0]} exited ${r.code}`);
      }
      return JSON.parse(r.stdout);
    };
    let file = this.tasksFile;
    if (!file) {
      const list = await ask("runs");
      if (list.v !== 1) return this.show(list); // draws as "Update herdr-spec-kit"
      file = this.picked = pickRun(list.runs, this.picked);
      if (!file) {
        this.report = null;
        this.message = "No live run";
        return;
      }
    }
    this.show(await ask("report", file));
  }

  async play(fixture, prev, cx) {
    const load = async (path) => {
      const text = await readTextFile(path);
      if (text == null) throw new Error(`No such fixture: ${path}`);
      return JSON.parse(text);
    };
    try {
      if (prev) {
        this.show(await load(prev));
        cx.notify();
        await cx.sleep(600);
      }
      this.show(await load(fixture));
    } catch (e) {
      this.message = String(e?.message ?? e);
    }
    cx.notify();
  }

  show(report) {
    const same = this.report?.run?.key === report.run?.key;
    this.flags = same ? diff(this.report, report) : NO_FLAGS;
    if (!same) this.manual = null;
    this.report = report;
    this.message = null;
  }

  // ---- pan, zoom, fit

  view() {
    if (this.manual) return this.manual;
    return this.bounds && this.size ? fit(this.bounds, this.size) : null;
  }

  move(change, cx) {
    const view = this.view();
    if (!view) return;
    this.manual = change(view);
    cx.notify();
  }

  // The point of a pointer event in the canvas's own px, else its middle.
  local(event) {
    if (event.local_position) return unzoom(event.local_position);
    return { x: (this.size?.width ?? 0) / 2, y: (this.size?.height ?? 0) / 2 };
  }

  wheel(e, cx) {
    if (e.modifiers.control || e.modifiers.platform) {
      const factor = Math.exp(Math.max(-60, Math.min(60, e.delta.y)) * 0.004);
      this.move((view) => zoomAt(view, this.local(e), factor), cx);
    } else {
      const d = unzoom(e.delta);
      this.move((view) => ({ ...view, x: view.x + d.x, y: view.y + d.y }), cx);
    }
  }

  dragged(e, cx) {
    if (!this.drag) return;
    if (e.pressed_button !== "left") { // released outside the window
      this.drag = null;
      return;
    }
    const at = unzoom(e.position);
    const { from, view } = this.drag;
    this.manual = { ...view, x: view.x + at.x - from.x, y: view.y + at.y - from.y };
    cx.notify();
  }

  // ---- drawing: every length is a world length times the zoom, as a mod has no transform.

  frame(group, view) {
    const z = view.zoom;
    return block(view.x + group.x * z, view.y + group.y * z, group.w * z, group.h * z)
      .rounded(12 * z).border(1).border_dashed().border_color(SITE.line).bg(SITE.group)
      .child(block(12 * z, 6 * z, (group.w - 24) * z, 15 * z)
        .child(line(group.label, 10.5, theme().muted, z)));
  }

  // Each straight segment is its own strip, so dashes can later move inside it.
  edge(edge, path, view) {
    const z = view.zoom;
    const color = edge.lit ? SITE.teal : edge.dashed && edge.met ? SITE.sky : SITE.edge;
    const width = Math.max(1, 2 * z);
    return path.segments.map((segment) => {
      const r = segmentRect(segment, view, width);
      const strip = block(r.x, r.y, r.w, r.h);
      if (!edge.dashed) return strip.bg(color);
      const [to_x, to_y] = r.vertical ? [width / 2, r.h] : [r.w, width / 2];
      const dashes = PathBuilder.stroke(width).dash_array([DASH.on * z, DASH.off * z])
        .move_to(r.vertical ? width / 2 : 0, r.vertical ? 0 : width / 2).line_to(to_x, to_y).build();
      return strip.overflow_hidden()
        .child(window.paint_path(dashes, color).absolute().left(0).top(0).size_full());
    });
  }

  pill(edge, path, view) {
    const z = view.zoom;
    const { x, y } = path.pill;
    return block(view.x + (x - PILL.w / 2) * z, view.y + (y - PILL.h / 2) * z, PILL.w * z, PILL.h * z)
      .flex().items_center().justify_center().rounded(5 * z).bg(SITE.panel).border(1).border_color(SITE.line)
      .text_size(10.5 * z).line_height(`${14 * z}px`).text_color(SITE.sky).child(edge.label);
  }

  box(node, at, view) {
    const z = view.zoom;
    const t = theme();
    const dark = settings().dark !== false;
    const fg = dark ? t.foreground : SITE.fg;
    const dim = dark ? t.muted : SITE.dim;
    const verified = node.color === "teal" && node.task.merged && node.task.verified;
    const [border, fill] = STATUS[node.color];
    return block(view.x + at.x * z, view.y + at.y * z, BOX.w * z, BOX.h * z)
      .rounded(10 * z).border((verified ? 2.2 : 1.6) * z).border_color(border).bg(verified ? VERIFIED_FILL : fill)
      .child(v_flex().size_full().justify_center().px(12 * z)
        .child(line(node.heading, 12.5, fg, z).font_weight(600))
        .child(line(node.status, 11, dim, z))
        .when(node.cost, (el) => el.child(line(node.cost, 11, dim, z))));
  }

  // Edges first, so a box hides any edge that passes behind it.
  drawing(g, placed, view) {
    const paths = g.edges.map((edge) => [edge, edgePath(placed.boxes[edge.from], placed.boxes[edge.to])]);
    return [
      ...placed.groups.map((group) => this.frame(group, view)),
      ...paths.flatMap(([edge, path]) => this.edge(edge, path, view)),
      ...g.nodes.map((node) => this.box(node, placed.boxes[node.id], view)),
      ...paths.filter(([edge]) => edge.dashed).map(([edge, path]) => this.pill(edge, path, view)),
    ];
  }

  notice(g) {
    if (g?.unsupported) return "Update herdr-spec-kit";
    if (g && !g.nodes.length) return "No tasks yet";
    return this.message ?? (g ? null : "Loading…");
  }

  render() {
    const t = theme();
    const g = this.report ? graph(this.report, this.flags) : null;
    const placed = g?.nodes.length ? layout(g) : null;
    this.bounds = placed?.bounds ?? null;
    const view = this.view();
    const notice = this.notice(g);
    return div().id("canvas").relative().size_full().overflow_hidden().bg(t.background)
      .font_family(this.font)
      .on_size_change((size, cx) => {
        const s = unzoom({ x: size.width, y: size.height });
        this.size = { width: s.x, height: s.y };
        cx.notify();
      })
      .on_mouse_down("left", (e) => {
        const from = unzoom(e.position);
        const start = this.view();
        if (start) this.drag = { from, view: start };
      })
      .on_window_mouse_move((e, cx) => this.dragged(e, cx))
      .on_window_mouse_up("left", () => { this.drag = null; })
      .on_scroll_wheel((e, cx) => this.wheel(e, cx))
      .on_pinch((e, cx) => this.move((view) => zoomAt(view, this.local(e), 1 + e.delta), cx))
      .when(placed && view, (el) => el.children(this.drawing(g, placed, view)))
      // Over the graph when there is one (a failed read keeps the last drawing), else in the middle.
      .when(notice, (el) => el.child(div().absolute().left(12).bottom(12).right(12)
        .when(!placed, (x) => x.top(12).flex().items_center().justify_center())
        .text_size(13).text_color(t.muted).child(notice)))
      .when(placed, (el) => el.child(div().id("fit").absolute().top(12).right(12).px(10).py(4)
        .rounded(6).bg(t.surface).border(1).border_color(t.border).cursor_pointer()
        .text_size(12).text_color(t.foreground).child("Fit")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { this.manual = null; cx.notify(); })));
  }
}
