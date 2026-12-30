"use strict";
const colors = [
  "#73e3c2",
  "#81adff",
  "#bca4ff",
  "#ffbe63",
  "#ff93a5",
  "#94ddee",
  "#dcdd77",
];
const refLabel = (s) => s.replace(/^refs\/(heads|remotes|tags)\//, "");
const isBranch = (ref) => /^refs\/(heads|remotes)\//.test(ref);
const isTrunk = (ref) =>
  /^refs\/(heads|remotes\/origin)\/(main|master)$/.test(ref);
function branchColors(refs) {
  const palette = [
    "#ff5375",
    "#ffd052",
    "#39e6a1",
    "#35cdf9",
    "#d883ff",
    "#ff9454",
    "#889fff",
    "#ff83c7",
  ];
  const names = [...new Set(refs.filter(isBranch))].sort(
    (a, b) =>
      Number(isTrunk(b)) - Number(isTrunk(a)) ||
      Number(a.startsWith("refs/remotes/")) -
        Number(b.startsWith("refs/remotes/")) ||
      a.localeCompare(b),
  );
  // Generate additional bright hues instead of recycling a short palette.
  return new Map(
    names.map((name, i) => [
      name,
      palette[i] ?? `hsl(${(i * 137.508) % 360} 85% 68%)`,
    ]),
  );
}
// Git records parents, not branch ownership. Reserve visible tips before
// following first parents so a newer branch cannot consume an older tip.
function branchLanes(rows) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const tips = [];
  for (const row of rows) {
    for (const ref of row.labels || []) {
      if (!isBranch(ref)) continue;
      const name = ref.replace(/^refs\/(heads|remotes\/origin)\//, "");
      const priority =
        (ref.startsWith("refs/heads/") ? 0 : 2) +
        (["main", "master"].includes(name) ? 0 : 1);
      tips.push({ row, name, priority, ref });
    }
  }
  tips.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
  const lanes = new Map(),
    assigned = new Map(),
    owners = new Map();
  for (const { row, name, ref } of tips) {
    if (assigned.has(row.id)) continue;
    if (!lanes.has(name)) lanes.set(name, lanes.size);
    assigned.set(row.id, lanes.get(name));
    owners.set(row.id, ref);
  }
  for (const { row } of tips) {
    let parent = byId.get(row.parents[0]);
    while (parent && !assigned.has(parent.id)) {
      assigned.set(parent.id, assigned.get(row.id));
      owners.set(parent.id, owners.get(row.id));
      parent = byId.get(parent.parents[0]);
    }
  }
  // Preserve topology lanes for history whose tips are outside this page.
  for (const row of rows) {
    if (!assigned.has(row.id))
      assigned.set(row.id, lanes.size + (row.lane ?? 0));
  }
  return { assigned, owners };
}
function graphLayout(
  rows,
  plan,
  width,
  height,
  mini = false,
  refs = {},
  swatches = branchColors([
    ...Object.keys(refs),
    ...rows.flatMap((row) => row.labels || []),
  ]),
) {
  const { assigned, owners } = branchLanes(rows);
  const nodes = [],
    edges = [],
    byId = new Map(),
    lanes = new Map(),
    levels = new Map();
  const left = mini ? 26 : 46,
    top = mini ? 12 : 26;
  const names = Object.entries(refs)
    .filter(([k]) => k.startsWith("refs/heads/"))
    .map(([k, v]) => [refLabel(k), v]);
  const rank = new Map();
  for (const c of [...rows].reverse()) {
    const lane = assigned.get(c.id);
    const owner = owners.get(c.id);
    const branches = (c.labels || []).filter(isBranch);
    const parents = c.parents.map((id) => byId.get(id)).filter(Boolean);
    const index = Math.max(
      (levels.get(lane) ?? -1) + 1,
      0,
      ...parents.map((p) => p.index + (lane === p.lane ? 1 : 1.52)),
    );
    const node = {
      ...c,
      lane,
      index,
      owner,
      branches,
      color: swatches.get(owner) ?? colors[lane % colors.length],
      kind: "commit",
      labels: (c.labels || []).map(refLabel),
    };
    nodes.push(node);
    byId.set(c.id, node);
    const previous = lanes.get(lane);
    levels.set(lane, index);
    lanes.set(lane, node);
    for (const p of parents) {
      const merging = c.parents[0] !== p.id;
      const path = merging ? p : node;
      edges.push({
        a: p,
        b: node,
        bypass: p.lane === lane && previous !== p,
        merging,
        owner: path.owner,
        color: path.color,
      });
    }
    if (c.parents.length > parents.length) node.cut = true;
  }
  const live = [...lanes.keys()].sort((a, b) => a - b);
  if (
    !plan &&
    !mini &&
    live.length >= 3 &&
    nodes.some((n) => n.lane === live[0] && isTrunk(n.owner))
  ) {
    // Keep a fork and its descendants on the same side of the trunk.
    const above = new Set();
    const seen = new Set([live[0]]);
    let forks = 0;
    for (const { a, b, merging } of edges) {
      if (merging || a.lane === b.lane || seen.has(b.lane)) continue;
      seen.add(b.lane);
      if (a.lane === live[0] ? forks++ % 2 : above.has(a.lane))
        above.add(b.lane);
    }
    live.sort((a, b) => (above.has(a) ? -a : a) - (above.has(b) ? -b : b));
  }
  const roots = new Map();
  for (const [name, oid] of names)
    if (byId.has(oid)) roots.set(name, byId.get(oid));
  if (plan) {
    for (const n of nodes)
      for (const label of n.labels) if (!roots.has(label)) roots.set(label, n);
    const required = new Set(
      plan.items.filter((i) => !i.base.startsWith("item:")).map((i) => i.base),
    );
    if (!nodes.length && !required.size)
      required.add(names[0]?.[0] || "virtual");
    for (const key of required)
      if (!roots.has(key)) {
        const lane = Math.max(-1, ...live) + 1;
        live.push(lane);
        const base = {
          kind: "base",
          id: "base:" + key,
          lane,
          index: 1,
          labels: [key === "virtual" ? "Future base" : key],
          color: colors[lane % colors.length],
          missing: !names.some(([name]) => name === key),
        };
        nodes.push(base);
        lanes.set(lane, base);
        roots.set(key, base);
      }
  }
  const nLive = live.length;
  live.forEach((v, i) => rank.set(v, i));
  const items = plan?.items ?? [];
  let depth = 1;
  const planned = new Map();
  function proposal(i) {
    if (planned.has(i.id)) return planned.get(i.id);
    const parent = i.base.startsWith("item:")
      ? items.find((v) => v.id === i.base.slice(5))
      : null;
    const a = parent ? proposal(parent) : roots.get(i.base);
    const level = (a?.level || 0) + 1;
    depth = Math.max(depth, level);
    const ordinal = items.indexOf(i);
    const point = {
      kind: "plan",
      item: i,
      id: i.id,
      labels: [i.name],
      level,
      color: colors[[2, 1, 3, 4, 5, 6, 0][ordinal % 7]],
    };
    planned.set(i.id, point);
    if (a) edges.push({ a, b: point, color: point.color, dash: true });
    return point;
  }
  items.forEach(proposal);
  const total = Math.max(nLive, items.length, 1);
  const h = Math.max(height, mini ? 0 : (total - 1) * 58 + 2 * top);
  const gap = mini
    ? Math.min(52, (h - 24) / Math.max(1, total - 1))
    : Math.min(80, (h - 2 * top) / Math.max(total - 1, 1));
  const middle =
    h / 2 -
    (mini ? 0 : Math.min(11, Math.max(0, (h - gap * (total - 1)) / 2 - top)));
  const last = Math.max(1, ...levels.values());
  const labelWidth = mini
    ? 2
    : Math.min(
        200,
        Math.max(
          122,
          ...[...lanes.values()].map(
            (n) => (n.labels[0] || "").length * 7 + 42,
          ),
        ),
      );
  const axis = plan ? width * 0.545 : 0;
  const end = plan
    ? axis - 16
    : mini
      ? width - 26
      : Math.max(width - labelWidth, left + last * 23);
  const world = plan
    ? Math.max(width, axis + depth * (mini ? 60 : 175) + (mini ? 30 : 135))
    : Math.max(width, end + labelWidth);
  const hasChildren = new Set(edges.filter((e) => !e.dash).map((e) => e.a));
  for (const n of nodes) {
    n.hasChildren = hasChildren.has(n);
    n.x =
      n.kind === "base" || (last === 1 && nodes.length === 1)
        ? end
        : left + ((end - left) * n.index) / last;
    n.y = middle + (rank.get(n.lane) - (nLive - 1) / 2) * gap;
    if (plan && lanes.get(n.lane) === n && !hasChildren.has(n)) n.x = end;
    if (plan && items.length > nLive) n.y -= (gap * (items.length - nLive)) / 2;
  }
  if (plan) {
    const floor = Math.max(1, items.length - 1);
    const span = Math.min(h - 62, items.length === 3 ? 240 : floor * 102);
    for (const [idx, i] of items.entries()) {
      const n = planned.get(i.id);
      n.x =
        axis + ((world - axis - Math.min(216, width * 0.24)) * n.level) / depth;
      n.y = middle + ((idx - (items.length - 1) / 2) * span) / floor;
      nodes.push(n);
    }
  }
  return { nodes, edges, width: world, height: h, axis, swatches };
}
class BranchCanvas {
  constructor(host, options) {
    this.host = host;
    this.options = options;
    this.mini = !!options.mini;
    this.canvas = host.querySelector("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.tip = host.querySelector(".hint");
    this.view = options.view || {};
    this.drag = null;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    if (!this.mini) this.input();
    this.resize();
  }
  destroy() {
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
  }
  resize() {
    const w = this.host.clientWidth,
      h = this.host.clientHeight;
    if (!w || !h) return;
    this.w = w;
    this.h = h;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.layout = graphLayout(
      this.options.rows,
      this.options.plan,
      w,
      h,
      this.mini,
      this.options.refs,
      this.options.swatches,
    );
    const v = this.view;
    if (v.scale == null) {
      v.scale = 1;
      v.x = w - this.layout.width;
      v.y = 0;
    }
    this.bound();
    this.paint();
  }
  bound() {
    const v = this.view;
    v.x = Math.min(
      this.w * 0.8,
      Math.max(this.w * 0.2 - this.layout.width * v.scale, v.x),
    );
    v.y = Math.min(
      this.h * 0.8,
      Math.max(this.h * 0.2 - this.layout.height * v.scale, v.y),
    );
  }
  schedule() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.paint());
  }
  zoom(factor, x = this.w / 2, y = this.h / 2) {
    const v = this.view,
      old = v.scale;
    v.scale = Math.min(5, Math.max(0.05, old * factor));
    v.x = x - ((x - v.x) * v.scale) / old;
    v.y = y - ((y - v.y) * v.scale) / old;
    this.bound();
    this.paint();
  }
  reset(fit = false) {
    const v = this.view;
    v.scale = fit
      ? Math.min(1, this.w / this.layout.width, this.h / this.layout.height)
      : 1;
    v.x = fit
      ? (this.w - this.layout.width * v.scale) / 2
      : this.w - this.layout.width;
    v.y = fit ? (this.h - this.layout.height * v.scale) / 2 : 0;
    this.paint();
  }
  locate(id) {
    const n = this.layout.nodes.find((n) => n.id === id);
    if (!n) return;
    const v = this.view,
      p = this.point(n);
    if (p.x < 16 || p.x > this.w - 16) v.x = this.w / 2 - n.x * v.scale;
    if (p.y < 20 || p.y > this.h - 20) v.y = this.h / 2 - n.y * v.scale;
    this.paint();
  }
  point(n) {
    return {
      x: n.x * this.view.scale + this.view.x,
      y: n.y * this.view.scale + this.view.y,
    };
  }
  paint() {
    if (!this.layout) return;
    const c = this.ctx,
      { nodes, edges, axis } = this.layout;
    if (!this.exporting) c.clearRect(0, 0, this.w, this.h);
    const mini = this.mini;
    if (!mini && !this.exporting) {
      const percent = this.host
        .closest(".board")
        .querySelector("[data-act=reset]");
      if (percent)
        percent.textContent = Math.round(this.view.scale * 100) + "%";
      const tick = this.host.closest(".board").querySelector(".ticks");
      if (tick && !this.options.plan) {
        const visible = nodes.filter(
          (n) => this.point(n).x >= 0 && this.point(n).x <= this.w,
        );
        const dates = [
          ...new Set(
            visible.map((n) =>
              new Date(n.time * 1000).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              }),
            ),
          ),
        ];
        const max = Math.max(2, Math.floor(this.w / 150));
        const labels =
          dates.length <= max
            ? dates
            : Array.from(
                { length: max },
                (_, i) =>
                  dates[Math.round((i * (dates.length - 1)) / (max - 1))],
              );
        tick.replaceChildren(
          ...labels.map((t) => {
            const el = document.createElement("span");
            el.textContent = t;
            return el;
          }),
        );
      }
    }
    c.lineWidth = 1.9;
    c.lineCap = "round";
    if (axis) {
      const ticks = this.host.closest(".board")?.querySelector(".ticks");
      if (ticks)
        ticks.style.gridTemplateColumns =
          Math.max(
            0,
            Math.min(this.w - 166, this.point({ x: axis, y: 0 }).x - 6),
          ) + "px auto";
      const x = this.point({ x: axis, y: 0 }).x;
      c.setLineDash([3, 6]);
      c.strokeStyle = "#536072";
      c.lineWidth = 1.3;
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, this.h);
      c.stroke();
      c.setLineDash([]);
      c.lineWidth = 1.9;
    }
    const liveGraph = !mini && !axis;
    const active = this.highlight;
    const activeOwner =
      active && nodes.find((n) => n.branches?.includes(active))?.owner;
    for (const edge of edges) {
      const a = this.point(edge.a),
        b = this.point(edge.b);
      if (
        b.x < 0 ||
        a.x > this.w ||
        Math.max(a.y, b.y) < 0 ||
        Math.min(a.y, b.y) > this.h
      )
        continue;
      const highlighted = active && edge.owner === activeOwner;
      c.strokeStyle = highlighted
        ? this.layout.swatches.get(active)
        : edge.color;
      c.globalAlpha = active && !highlighted ? 0.22 : 1;
      c.lineWidth = liveGraph
        ? highlighted
          ? 4.5
          : isTrunk(edge.owner)
            ? 3.8
            : 2.7
        : 1.9;
      c.setLineDash(edge.dash ? [5, 7] : []);
      c.beginPath();
      c.moveTo(a.x, a.y);
      const dx = Math.min((b.x - a.x) * 0.52, 60);
      if (edge.bypass) {
        const offset = mini ? -10 : -56;
        c.bezierCurveTo(
          a.x + dx,
          a.y + offset,
          b.x - dx,
          b.y + offset,
          b.x,
          b.y,
        );
      } else if (a.y === b.y) c.lineTo(b.x, b.y);
      else {
        const span = Math.min(b.x - a.x, 130);
        const start = edge.merging ? b.x - span : a.x;
        const end = start + span;
        c.lineTo(start, a.y);
        c.bezierCurveTo(
          start + span * 0.54,
          a.y,
          end - span * 0.54,
          b.y,
          end,
          b.y,
        );
        c.lineTo(b.x, b.y);
      }
      c.stroke();
    }
    c.setLineDash([]);
    this.targets = [];
    const used = [];
    for (const n of nodes) {
      const { x, y } = this.point(n);
      if (x < -200 || x > this.w + 10 || y < -20 || y > this.h + 20) continue;
      const focus = !mini && n.id === this.options.selected,
        prop = n.kind === "plan";
      const matches = active && n.owner === activeOwner;
      c.globalAlpha = active && !matches ? 0.25 : 1;
      c.lineWidth = 1.9;
      if (n.cut || n.kind === "base") {
        c.setLineDash(n.missing || n.cut ? [3, 5] : []);
        c.strokeStyle = n.color;
        c.beginPath();
        c.moveTo(n.kind === "base" ? 30 : x - 28, y);
        c.lineTo(x, y);
        c.stroke();
        c.setLineDash([]);
      }
      const dot = (r, fill, stroke, l) => {
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fillStyle = fill;
        c.fill();
        c.strokeStyle = stroke;
        c.lineWidth = l;
        c.stroke();
      };
      if (focus) dot(11, "#101a27", n.color, 1.6);
      dot(
        prop
          ? 6.5
          : focus
            ? 6
            : liveGraph
              ? Math.min(5, 5 * this.view.scale)
              : 4,
        liveGraph || (focus && !prop) ? n.color : "#111c28",
        n.color,
        liveGraph ? 1 : 1.9,
      );
      if (liveGraph && n.branches.length > 1) {
        const step = (2 * Math.PI) / n.branches.length;
        n.branches.forEach((ref, i) => {
          c.beginPath();
          c.arc(x, y, 8, i * step, (i + 1) * step);
          c.strokeStyle = this.layout.swatches.get(ref);
          c.lineWidth = 2.5;
          c.stroke();
        });
      }
      if (matches && n.branches.includes(active))
        dot(14, "transparent", this.layout.swatches.get(active), 2);
      if (prop) {
        c.fillStyle = n.color;
        c.fillRect(x - 2.5, y - 0.75, 5, 1.5);
        c.fillRect(x - 0.75, y - 2.5, 1.5, 5);
      }
      if (mini) continue;
      const target = { n, x, y };
      this.targets.push(target);
      if (n.labels.length) {
        const name = n.labels[0],
          text =
            (name.length > 22 ? name.slice(0, 20) + "…" : name) +
            (n.labels.length > 1 ? " +" + (n.labels.length - 1) : "");
        c.font = liveGraph
          ? "bold 12px Plex, monospace"
          : "11px Plex, monospace";
        const width = c.measureText(text).width + 16;
        let lx = x + 16,
          ly = y - 13;
        if (axis && !prop) {
          lx = Math.max(5, x - width - 6);
          ly = y - 34;
        } else if (lx + width > this.w) {
          lx = x - width - 9;
          ly = y - 34;
        }
        if (!axis && n.hasChildren) ly = y - 34;
        if (ly < 0) ly = y + 10;
        const rect = [lx, ly, width, 26];
        if (
          !focus &&
          used.some(
            ([a, b, w]) =>
              Math.abs(b - ly) < 25 && lx < a + w && a < lx + width,
          )
        )
          continue;
        used.push(rect);
        target.rect = rect;
        c.fillStyle = "#152234";
        c.beginPath();
        c.roundRect(...rect, 5);
        c.fill();
        c.fillStyle = n.color;
        c.fillText(text, lx + 8, ly + 17);
      }
    }
    c.globalAlpha = 1;
    if (!mini) this.hint(this.hover);
  }
  hint(t) {
    if (!this.tip) return;
    const el = this.tip;
    el.hidden = !t;
    if (!t) return;
    const n = t.n;
    el.replaceChildren();
    const code = document.createElement("code");
    code.style.color = n.color;
    code.textContent =
      n.kind === "commit" ? n.id.slice(0, 8) : n.labels.join(", ");
    const desc = document.createElement("span");
    desc.textContent = n.subject || n.item?.owner || "";
    el.append(code, desc);
    if (this.hover && n.labels.length > 1) {
      const refs = document.createElement("small");
      refs.textContent = n.labels.join(", ");
      el.append(refs);
    }
    if (this.hover && n.author) {
      const meta = document.createElement("small");
      meta.textContent =
        n.author + " · " + new Date(n.time * 1000).toLocaleString();
      el.append(meta);
    }
    el.style.left =
      Math.max(
        4,
        Math.min(this.w - el.offsetWidth - 4, t.x - el.offsetWidth * 0.88),
      ) + "px";
    el.style.top =
      (t.y < el.offsetHeight + 20 ? t.y + 15 : t.y - el.offsetHeight - 18) +
      "px";
  }
  hit(x, y) {
    let best = 11,
      node;
    for (const t of this.targets || []) {
      const d = Math.hypot(x - t.x, y - t.y);
      if (d < best) {
        best = d;
        node = t;
      }
      if (t.rect) {
        const [a, b, w, h] = t.rect;
        if (x >= a && x <= a + w && y >= b && y <= b + h) node = t;
      }
    }
    return node;
  }
  input() {
    const c = this.canvas,
      v = this.view;
    c.onpointerdown = (e) => {
      if (e.button !== 0) return;
      c.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, ox: v.x, oy: v.y };
    };
    c.onpointermove = (e) => {
      if (this.drag) {
        const d = this.drag;
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 3) d.moved = true;
        if (d.moved) {
          v.x = d.ox + e.clientX - d.x;
          v.y = d.oy + e.clientY - d.y;
          this.hover = null;
          this.bound();
          this.schedule();
          c.style.cursor = "grabbing";
        }
        return;
      }
      const t = this.hit(e.offsetX, e.offsetY);
      c.style.cursor = t ? "pointer" : "grab";
      if (this.hover !== t) {
        this.hover = t;
        this.hint(t);
        if (!t) this.schedule();
      }
    };
    c.onpointerleave = () => {
      this.hover = null;
      this.schedule();
    };
    c.onpointercancel = () => (this.drag = null);
    c.onpointerup = (e) => {
      const d = this.drag;
      this.drag = null;
      if (d && !d.moved) {
        const t = this.hit(e.offsetX, e.offsetY);
        if (t) this.options.select(t.n, false);
      }
    };
    c.oncontextmenu = (e) => {
      e.preventDefault();
      const t = this.hit(e.offsetX, e.offsetY);
      if (t) this.options.select(t.n, true);
    };
    c.onwheel = (e) => {
      e.preventDefault();
      this.hover = null;
      if (e.ctrlKey || e.metaKey)
        this.zoom(Math.exp(-e.deltaY * 0.002), e.offsetX, e.offsetY);
      else {
        v.x -= e.deltaX + (e.shiftKey ? e.deltaY : 0);
        v.y -= e.shiftKey ? 0 : e.deltaY;
        this.bound();
        this.schedule();
      }
    };
    c.onkeydown = (e) => {
      if (["+", "=", "-", "0"].includes(e.key)) {
        e.preventDefault();
        if (e.key === "0") this.reset();
        else this.zoom(e.key === "-" ? 0.8 : 1.25);
        return;
      }
      const nodes = this.layout.nodes;
      let idx = nodes.findIndex((n) => n.id === this.options.selected);
      if (e.key === "Enter" && nodes[idx]) {
        guard(() => details(nodes[idx].id));
        return;
      }
      if (!e.key.startsWith("Arrow") || !nodes.length) return;
      e.preventDefault();
      idx = Math.max(
        0,
        Math.min(nodes.length - 1, idx + (/Right|Down/.test(e.key) ? 1 : -1)),
      );
      this.options.selected = nodes[idx].id;
      this.locate(this.options.selected);
      this.options.focus(nodes[idx]);
    };
  }
}
