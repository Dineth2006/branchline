"use strict";
const canvasData = (key) => ((plan.canvas ??= {})[key] ??= { commits: [] });
const parentKey = (base) => (base.startsWith("item:") ? base : "base:" + base);
function milestone(key, index = -1, x) {
  const node = graph.cards.get(key),
    commits = plan.canvas?.[key]?.commits || [],
    existing = commits[index];
  modal(
    existing ? "Edit planned commit" : "Add planned commit",
    "<p>" +
      esc(node.name) +
      " · Draft only. No Git commit will be created.</p>" +
      field("Commit title", "commitTitle", existing?.title, "Homepage") +
      check("Completed", "commitDone", existing?.done) +
      '<div class="cluster actions">' +
      (existing ? btn("deleteMilestone", "Remove", "trash-2", "danger") : "") +
      btn("close", "Cancel") +
      primary("saveMilestone", existing ? "Save changes" : "Add commit") +
      "</div>",
  );
  const input = $("commitTitle");
  input.maxLength = 200;
  input.focus();
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing)
      $("panel").querySelector('[data-act="saveMilestone"]').click();
  };
  actions.saveMilestone = () => {
    const title = val("commitTitle");
    if (!title) throw Error("Enter a commit title.");
    if (!existing && commits.length >= 256)
      throw Error("This branch already has 256 planned commits.");
    const commit = {
      x: existing?.x ?? x,
      title,
      done: $("commitDone").checked,
    };
    if (existing) commits[index] = commit;
    else {
      const insert =
        graph.cards.get(key).points?.findIndex((p) => p.x > x) ?? -1;
      canvasData(key).commits.splice(
        insert < 0 ? commits.length : insert,
        0,
        commit,
      );
    }
    changedPlan();
    graph.reveal(key);
  };
  actions.deleteMilestone = async () => {
    if (
      await confirmAction("Remove planned commit?", existing.title, "Remove")
    ) {
      commits.splice(index, 1);
      changedPlan();
    }
  };
}
actions.milestone = (key) => milestone(key);
const timelineStep = 136;
function arrangedCanvas(timeline) {
  const canvas = structuredClone(plan.canvas || {});
  const data = (n) => (canvas[n.key] ??= { commits: [] });
  // Replay the visible order on a grid. A fork shares its parent's
  // anchor, while a merge needs space on both the source and target.
  const events = [],
    tips = new Map(),
    step = timelineStep;
  let phaseStart = 0;
  for (const phase of timeline.phases.slice(1)) {
    events.push({
      x: phase.start,
      order: 1,
      run: () => {
        phaseStart = Math.max(...tips.values());
      },
    });
  }
  for (const n of timeline.cards.values()) {
    tips.set(n, 0);
    if (n.item) {
      const parent = timeline.cards.get(parentKey(n.item.base));
      events.push({
        x: n.anchorX,
        order: 2,
        run: () => {
          const from = Math.max(phaseStart, tips.get(parent));
          data(n).fork = [from, from + step, n.y < 0 ? -104 : 104];
          tips.set(n, from + step);
        },
      });
    }
    n.points.forEach((p, index) =>
      events.push({
        x: p.x,
        run: () => {
          const x = tips.get(n) + step;
          data(n).commits[index].x = x;
          tips.set(n, x);
        },
      }),
    );
  }
  for (const { source, dest, at } of timeline.merges || []) {
    events.push({
      x: at,
      run: () => {
        const x = Math.max(tips.get(source), tips.get(dest)) + step;
        data(source).landing = x;
        tips.set(dest, x);
      },
    });
  }
  for (const event of events.sort(
    (a, b) => a.x - b.x || (a.order || 0) - (b.order || 0),
  ))
    event.run();
  for (const node of Object.values(canvas)) delete node.position;
  return canvas;
}
actions.arrangePlan = () => {
  plan.canvas = arrangedCanvas(planTimeline());
  views.plan = {};
  views.timeline = {};
  changedPlan();
};
function planTimeline() {
  return graph instanceof PhaseTimeline
    ? graph
    : new PhaseTimeline(document.createElement("div"), true);
}
function extendNode(node, position) {
  modal(
    "Add to " + node.name,
    listing(
      "forkNode",
      "",
      "New branch",
      "Branch from " + node.name,
      "git-branch",
    ) +
      listing(
        "milestone",
        node.key,
        "Planned commit",
        "Track a step on " + node.name,
        "git-commit-horizontal",
      ) +
      (node.item
        ? listing(
            "planPull",
            "",
            "Plan pull request",
            node.item.mergeTarget
              ? "Review merge into " + node.item.mergeTarget
              : "Choose a target branch",
            "git-pull-request",
          )
        : ""),
  );
  actions.planPull = () => planPull(node);
  actions.forkNode = () =>
    editItem(
      "",
      node.base,
      position,
      node.item ? node.item.phase || 1 : lastPhase(),
    );
}
function planPull(node, target) {
  editItem(node.item.id);
  $("mergeTarget").value =
    target || node.item.mergeTarget || baseName(node.item);
  $("mergeTarget").select();
}
class PlanCanvas {
  constructor(host, layoutOnly = false, canvas = plan.canvas) {
    this.canvas = canvas;
    this.host = host;
    this.view = layoutOnly
      ? {}
      : (views[timelineMode ? "timeline" : "plan"] ??= {});
    this.options = { selected: selectedPlan };
    this.cards = new Map();
    this.layout = {
      nodes: plan.items.map((item) => ({ kind: "plan", id: item.id, item })),
    };
    host.classList.add("nodeStage");
    host.tabIndex = 0;
    host.setAttribute(
      "aria-label",
      "Branch planner. Drag nodes or connect branches with their sockets.",
    );
    host.innerHTML =
      '<div class="nodeWorld"><svg class="wires" aria-hidden="true"></svg></div>';
    this.world = host.firstChild;
    this.svg = this.world.firstChild;
    const bases = new Set([trunkName()]);
    for (const item of plan.items)
      if (!item.base.startsWith("item:")) bases.add(item.base);
    if (this instanceof PhaseTimeline)
      for (const i of plan.items)
        if (i.mergeTarget && !plan.items.some((p) => p.name === i.mergeTarget))
          bases.add(i.mergeTarget);
    for (const key of Object.keys(canvas || {}))
      if (key.startsWith("base:")) bases.add(key.slice(5));
    for (const base of bases)
      this.add(
        parentKey(base),
        base === "virtual" ? "Future base" : base,
        base,
        0,
      );
    const depth = (item) =>
      item.base.startsWith("item:")
        ? 1 + depth(itemById(item.base.slice(5)))
        : 1;
    for (const item of plan.items)
      this.add(
        "item:" + item.id,
        item.name,
        "item:" + item.id,
        depth(item),
        item,
      );
    this.arrange();
    if (layoutOnly) return;
    if (this.view.scale == null) this.reset(true);
    else this.paint();
    this.input();
    this.observer = new ResizeObserver(() => this.paint());
    this.observer.observe(host);
  }
  add(key, name, base, depth, item) {
    const el = document.createElement("section"),
      commits = plan.canvas?.[key]?.commits || [];
    const color = item
      ? ["#ffac67", "#bda5ff", "#69ccff", "#ff829e"][
          plan.items.indexOf(item) % 4
        ]
      : "#73e3c2";
    const n = { key, name, base, depth, item, el, color };
    this.cards.set(key, n);
    el.className = "branchNode";
    el.dataset.node = key;
    el.style.setProperty("--tone", color);
    const status = item
      ? item.owner || "Unassigned"
      : base === "virtual"
        ? "Bind later"
        : snap.refs?.["refs/heads/" + base]?.slice(0, 8) || "Unavailable";
    el.innerHTML =
      (item
        ? '<span class="socket input" title="Drop a connection here to change the base"></span>'
        : "") +
      '<button class="socket output" aria-label="Branch or commit from ' +
      esc(name) +
      '" title="Drag to branch or click to add"></button>' +
      '<div class="nodeHead">' +
      icon("git-branch") +
      '<strong class="truncate" title="' +
      esc(name) +
      '">' +
      esc(name) +
      "</strong>" +
      (item ? ib("editBranch", "pencil", "Edit branch", item.id) : "") +
      "</div>" +
      '<div class="nodeMeta"><span class="truncate">' +
      esc(status) +
      "</span><span>" +
      (commits.length
        ? commits.filter((c) => c.done).length +
          " / " +
          commits.length +
          " done"
        : item
          ? "Phase " + (item.phase || 1)
          : "Base") +
      "</span></div>" +
      (item
        ? btn(
            "editBranch",
            "Phase " +
              (item.phase || 1) +
              " · " +
              (item.mergeTarget ? "PR → " + item.mergeTarget : "Keep open"),
            "git-pull-request",
            "phaseLink",
            item.id,
          )
        : "") +
      commits
        .map(
          (c, i) =>
            '<div class="commitStep"><input type="checkbox" aria-label="Completed ' +
            esc(c.title) +
            '" ' +
            (c.done ? "checked" : "") +
            '><button class="truncate" title="' +
            esc(c.title) +
            '">' +
            esc(c.title) +
            "</button></div>",
        )
        .join("") +
      btn("milestone", "Planned commit", "plus", "addStep", key);
    el.querySelectorAll(".commitStep").forEach((row, i) => {
      row.firstChild.onchange = () => {
        commits[i].done = row.firstChild.checked;
        changedPlan();
      };
      row.lastChild.onclick = () => milestone(key, i);
    });
    el.querySelector(".output").onclick = (e) => {
      if (e.detail === 0) extendNode(n);
    };
    this.world.append(el);
  }
  arrange() {
    const columns = new Map();
    for (const n of this.cards.values()) {
      if (!columns.has(n.depth)) columns.set(n.depth, []);
      columns.get(n.depth).push(n);
    }
    for (const group of columns.values()) {
      let y = -group.reduce((h, n) => h + n.el.offsetHeight + 28, 0) / 2 + 14;
      for (const n of group) {
        [n.x, n.y] = plan.canvas?.[n.key]?.position || [n.depth * 308, y];
        y += n.el.offsetHeight + 28;
      }
    }
  }
  transform() {
    const { scale, x, y } = this.view;
    this.world.style.transform =
      "translate(" + x + "px," + y + "px) scale(" + scale + ")";
    this.host.style.backgroundPosition = x + "px " + y + "px";
    this.host.style.backgroundSize = 24 * scale + "px " + 24 * scale + "px";
    this.host
      .closest(".board")
      .querySelector('[data-act="reset"]').textContent =
      Math.round(scale * 100) + "%";
  }
  paint() {
    this.transform();
    const paths = [];
    const wire = (n, bx, by, color) => {
      const ax = n.x + n.el.offsetWidth,
        ay = n.y + 22,
        d = Math.max(55, Math.abs(bx - ax) * 0.48);
      paths.push(
        '<path stroke="' +
          color +
          '" d="M ' +
          ax +
          " " +
          ay +
          " C " +
          (ax + d) +
          " " +
          ay +
          " " +
          (bx - d) +
          " " +
          by +
          " " +
          bx +
          " " +
          by +
          '"/>',
      );
    };
    for (const n of this.cards.values()) {
      n.el.style.transform = "translate(" + n.x + "px," + n.y + "px)";
      n.el.classList.toggle(
        "picked",
        !!n.item && n.item.id === this.options.selected,
      );
      if (n.item)
        wire(this.cards.get(parentKey(n.item.base)), n.x, n.y + 22, n.color);
    }
    if (this.link) wire(this.link.from, this.link.x, this.link.y, "#fff");
    this.svg.innerHTML = paths.join("");
  }
  reset(fit = false) {
    const all = [...this.cards.values()],
      left = Math.min(...all.map((n) => n.x)),
      top = Math.min(...all.map((n) => n.y));
    const w = Math.max(...all.map((n) => n.x + n.el.offsetWidth)) - left,
      h = Math.max(...all.map((n) => n.y + n.el.offsetHeight)) - top;
    const scale = fit
      ? Math.max(
          0.05,
          Math.min(
            1,
            (this.host.clientWidth - 60) / w,
            (this.host.clientHeight - 40) / h,
          ),
        )
      : 1;
    Object.assign(this.view, {
      scale,
      x: this.host.clientWidth / 2 - (left + w / 2) * scale,
      y: this.host.clientHeight / 2 - (top + h / 2) * scale,
    });
    this.paint();
  }
  zoom(factor, x = this.host.clientWidth / 2, y = this.host.clientHeight / 2) {
    const v = this.view,
      s = Math.min(2.5, Math.max(0.05, v.scale * factor));
    v.x = x - ((x - v.x) * s) / v.scale;
    v.y = y - ((y - v.y) * s) / v.scale;
    v.scale = s;
    this.transform();
  }
  locate(id) {
    this.reveal("item:" + id);
  }
  reveal(key) {
    const n = this.cards.get(key),
      v = this.view;
    if (!n) return;
    const r = n.el.getBoundingClientRect(),
      h = this.host.getBoundingClientRect();
    if (
      r.left < h.left ||
      r.right > h.right ||
      r.top < h.top ||
      r.bottom > h.bottom
    ) {
      v.x = this.host.clientWidth / 2 - (n.x + n.el.offsetWidth / 2) * v.scale;
      v.y =
        this.host.clientHeight / 2 - (n.y + n.el.offsetHeight / 2) * v.scale;
      this.paint();
    }
  }
  destroy() {
    this.observer.disconnect();
  }
  input() {
    const host = this.host,
      v = this.view;
    let drag;
    const point = (e) => {
      const r = host.getBoundingClientRect();
      return {
        x: (e.clientX - r.left - v.x) / v.scale,
        y: (e.clientY - r.top - v.y) / v.scale,
      };
    };
    const target = (e) =>
      this.cards.get(
        document.elementFromPoint(e.clientX, e.clientY)?.closest(".branchNode")
          ?.dataset.node,
      );
    host.onwheel = (e) => {
      e.preventDefault();
      const r = host.getBoundingClientRect();
      this.zoom(
        e.deltaY > 0 ? 0.88 : 1 / 0.88,
        e.clientX - r.left,
        e.clientY - r.top,
      );
    };
    host.onpointerdown = (e) => {
      if (e.button !== 0 || drag) return;
      const socket = e.target.closest(".output");
      if (!socket && e.target.closest("button,input,.input")) return;
      const n = this.cards.get(e.target.closest(".branchNode")?.dataset.node);
      e.preventDefault();
      host.focus({ preventScroll: true });
      host.setPointerCapture(e.pointerId);
      drag = {
        n,
        socket,
        x: e.clientX,
        y: e.clientY,
        ox: n ? n.x : v.x,
        oy: n ? n.y : v.y,
      };
      if (socket) this.link = { from: n, ...point(e) };
      if (n?.item) {
        selectedPlan = this.options.selected = n.item.id;
        renderSide();
        this.paint();
      }
    };
    host.onpointermove = (e) => {
      if (!drag) return;
      const { n, x, y, ox, oy } = drag,
        dx = e.clientX - x,
        dy = e.clientY - y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      if (this.link) Object.assign(this.link, point(e));
      else if (n) {
        n.x = ox + dx / v.scale;
        n.y = oy + dy / v.scale;
      } else {
        v.x = ox + dx;
        v.y = oy + dy;
        this.transform();
        return;
      }
      this.paint();
    };
    host.onpointerup = (e) => {
      if (!drag) return;
      const { n, moved, socket } = drag;
      drag = null;
      this.link = null;
      this.paint();
      if (socket) {
        const dest = target(e);
        if (!moved || !dest) {
          const p = point(e);
          extendNode(n, moved ? [p.x, p.y - 22] : undefined);
        } else if (n.item && !dest.item && dest.base !== "virtual")
          planPull(n, dest.name);
        else if (dest.item && dest !== n) editItem(dest.item.id, n.base);
        else toast("Connect to a different planned branch.");
      } else if (n && moved) {
        canvasData(n.key).position = [n.x, n.y];
        dirty = true;
        pendingApply = null;
        footer();
      }
    };
    host.onpointercancel = () => {
      if (!drag) return;
      Object.assign(drag.n || v, { x: drag.ox, y: drag.oy });
      this.link = null;
      drag = null;
      this.paint();
    };
    host.onkeydown = (e) => {
      if (e.key === "Escape") host.onpointercancel();
    };
  }
}

// Lay out the same draft as a sequence of forks, commits and PR merges.
// A branch tip advances only after its own commits or an incoming merge.
class PhaseTimeline extends PlanCanvas {
  add(key, name, base, depth, item) {
    const color = item
      ? ["#ffd052", "#39e6a1", "#35cdf9", "#d883ff", "#ff9454", "#889fff"][
          plan.items.indexOf(item) % 6
        ]
      : "#ff637e";
    this.cards.set(key, { key, name, base, depth, item, color, points: [] });
  }
  arrange() {
    this.host.setAttribute(
      "aria-label",
      "Planned history by phase. Select a branch, commit or pull request.",
    );
    const cards = [...this.cards.values()],
      bases = cards.filter((n) => !n.item);
    const phases = [...new Set(plan.items.map((i) => i.phase || 1))].sort(
      (a, b) => a - b,
    );
    if (!phases.length) phases.push(1);
    const paths = [],
      headers = [];
    const step = timelineStep;
    const path = (a, b, color, merge = false) => {
      const bend = Math.min(84, b.x - a.x);
      const sx = merge ? b.x - bend : a.x,
        ex = sx + bend;
      paths.push(
        '<path stroke="' +
          color +
          '" d="M ' +
          a.x +
          " " +
          a.y +
          " H " +
          sx +
          " C " +
          (sx + bend * 0.55) +
          " " +
          a.y +
          " " +
          (ex - bend * 0.55) +
          " " +
          b.y +
          " " +
          ex +
          " " +
          b.y +
          " H " +
          b.x +
          '"/>',
      );
    };
    const point = (n, x, title, kind, action, detail = title) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "phasePoint " + kind;
      el.title = detail;
      el.setAttribute("aria-label", detail);
      el.style.setProperty("--tone", n.color);
      el.style.left = x + "px";
      el.style.top = n.y + "px";
      el.innerHTML = "<i></i><span>" + esc(title) + "</span>";
      el.anchor = { n: this.cards.get(n.key), x };
      el.onclick = (e) => {
        if (!e.detail || !this.suppressClick) action();
      };
      this.world.append(el);
      return el;
    };
    const advance = (n, x) => {
      const end = { x, y: n.y };
      path(n.tip, end, n.color);
      n.tip = end;
    };
    const commits = (n) => {
      for (const [index, c] of (
        this.canvas?.[n.key]?.commits || []
      ).entries()) {
        advance(n, Math.max(n.tip.x + 40, c.x ?? n.tip.x + step));
        n.points.push(n.tip);
        point(
          n,
          n.tip.x,
          c.title,
          "step" + (c.done ? " done" : ""),
          () => milestone(n.key, index),
          n.name + " · " + c.title,
        );
      }
    };
    let left = 0;
    bases.forEach((n, i) => {
      n.y = i * 104;
      n.x = 0;
      n.tip = { x: 0, y: n.y };
      n.el = point(n, 0, n.name, "branch", () => extendNode(n));
      const live =
        snap.refs?.["refs/heads/" + n.name] ||
        snap.refs?.["refs/remotes/origin/" + n.name];
      n.empty = !live && !this.canvas?.[n.key]?.commits.length;
      if (!live) n.el.classList.add("emptyRoot");
      commits(n);
      left = Math.max(left, n.tip.x);
    });
    const pick = (n) => {
      this.options.selected = selectedPlan = n.item.id;
      this.paint();
      renderSide();
    };
    const target = (n) =>
      cards.find((p) => p.item && p.name === n.item.mergeTarget) ||
      this.cards.get("base:" + n.item.mergeTarget);
    let minY = 0,
      maxY = (bases.length - 1) * 104;
    const occupied = new Set(bases.map((b) => b.y));
    for (const phase of phases) {
      const group = cards
        .filter((n) => n.item && (n.item.phase || 1) === phase)
        .sort((a, b) => a.depth - b.depth);
      const start = headers.length ? left : 0;
      let first = left;
      let lane = 0;
      for (const n of group) {
        const parent = this.cards.get(parentKey(n.item.base));
        const fork = this.canvas?.[n.key]?.fork;
        if (fork) {
          n.y = Math.round(fork[2] / 104) * 104;
          const direction = n.y < parent.y ? -104 : 104;
          while (occupied.has(n.y)) n.y += direction;
        } else
          do {
            lane++;
            n.y =
              lane % 2
                ? -Math.ceil(lane / 2) * 104
                : (bases.length - 1 + lane / 2) * 104;
          } while (occupied.has(n.y));
        occupied.add(n.y);
        minY = Math.min(minY, n.y);
        maxY = Math.max(maxY, n.y);
        if (parent.tip.x < start) advance(parent, start);
        const anchor = Math.max(start, parent.x, fork?.[0] ?? parent.tip.x);
        n.anchorX = anchor;
        first = Math.min(first, anchor);
        n.x = Math.max(anchor + 60, fork?.[1] ?? anchor + step);
        n.tip = { x: n.x, y: n.y };
        path({ x: anchor, y: parent.y }, n.tip, n.color);
        n.el = point(
          n,
          n.x,
          n.name,
          "branch",
          () => {
            pick(n);
            extendNode(n);
          },
          n.name + " · Add branch or commit",
        );
        commits(n);
      }
      let end = Math.max(left, ...group.map((n) => n.tip.x));
      const landing = (n) => this.canvas?.[n.key]?.landing ?? Infinity;
      const pending = group
        .filter((n) => n.item.mergeTarget)
        .sort((a, b) => landing(a) - landing(b));
      // Nested PRs land before their target is merged upstream.
      while (pending.length) {
        const index = pending.findIndex(
          (p) => !pending.some((q) => target(q) === p),
        );
        if (index < 0) break;
        const n = pending.splice(index, 1)[0],
          dest = target(n);
        if (!dest?.tip) continue;
        const at = Math.max(
          n.tip.x + 72,
          (dest.lastMerge ?? dest.x) + 60,
          this.canvas?.[n.key]?.landing ?? end + step,
        );
        end = Math.max(end, at);
        dest.lastMerge = at;
        if (dest.tip.x < at) advance(dest, at);
        n.closed = true;
        path(n.tip, { x: at, y: dest.y }, n.color, true);
        this.merges ??= [];
        this.merges.push({ source: n, dest, at, phase });
        const label = n.name + " → " + dest.name;
        point(
          { ...dest, y: dest.y, color: n.color },
          at,
          "PR → " + dest.name,
          "merge",
          () => {
            pick(n);
            editItem(n.item.id);
          },
          "Planned PR · " + label,
        );
      }
      for (const n of group) if (n.item.mergeTarget) occupied.delete(n.y);
      end = Math.max(end, start + step);
      for (const n of bases) if (n.tip.x < end) advance(n, end);
      headers.push({
        phase,
        start: headers.length ? start : first,
        end,
        group,
      });
      left = end;
    }
    this.svg.innerHTML = paths.join("");
    this.phases = headers;
    this.host.classList.add("lineEditor");
    for (const n of cards) {
      if (n.closed) continue;
      const rail = document.createElement("div");
      rail.className = "planRail";
      rail.dataset.branch = n.name;
      rail.style.setProperty("--tone", n.color);
      rail.style.left = n.x + "px";
      rail.style.top = n.y + "px";
      this.world.prepend(rail);
      n.rail = rail;
    }
    this.ghost = document.createElement("div");
    this.ghost.className = "ghostCommit";
    this.ghost.hidden = true;
    this.world.append(this.ghost);
    this.preview = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "path",
    );
    this.preview.setAttribute("stroke-dasharray", "6 4");
    this.svg.append(this.preview);
    for (const { phase, start, end, group } of headers) {
      const bar = document.createElement("div");
      bar.className = "phaseBar";
      bar.style.left = start + "px";
      bar.style.top = minY - 86 + "px";
      bar.style.width = end - start + "px";
      bar.style.height = maxY - minY + 142 + "px";
      const count = group.filter((n) => n.item.mergeTarget).length;
      bar.textContent =
        "Phase " + phase + "  ·  " + count + (count === 1 ? " PR" : " PRs");
      this.world.append(bar);
    }
    this.bounds = { w: left + 148, h: maxY - minY + 176, top: minY - 98 };
    if (!plan.items.length && !plan.canvas && this.view.scale == null)
      Object.assign(this.view, {
        scale: 1,
        x: 88,
        y: this.host.clientHeight / 2,
      });
  }
  transform() {
    super.transform();
    const right = (this.host.clientWidth - this.view.x) / this.view.scale;
    for (const n of this.cards.values())
      if (n.rail) n.rail.style.width = Math.max(150, right - n.x - 14) + "px";
  }
  async merge(source, dest, x) {
    const original = plan;
    const items = plan.items.map((i) =>
      i === source.item ? { ...i, mergeTarget: dest.name } : i,
    );
    await raw("validate", { plan: { ...original, items } });
    if (graph !== this || plan !== original) return;
    plan.items = items;
    canvasData(source.key).landing = x;
    selectedPlan = source.item.id;
    changedPlan();
  }
  input() {
    const { host, view: v, ghost, preview } = this;
    let drag;
    const xy = (e) => {
      const box = host.getBoundingClientRect();
      return {
        x: (e.clientX - box.left - v.x) / v.scale,
        y: (e.clientY - box.top - v.y) / v.scale,
      };
    };
    const near = (p, range = 12) =>
      [...this.cards.values()].find(
        (n) => n.rail && p.x >= n.x && Math.abs(n.y - p.y) * v.scale < range,
      );
    const anchor = (e) => e.target.closest(".phasePoint")?.anchor;
    const clear = () => {
      ghost.hidden = true;
      preview.removeAttribute("d");
      host.classList.remove("drawing");
    };
    const hover = (e) => {
      const p = xy(e),
        n = near(p);
      ghost.hidden = !n || !!anchor(e);
      if (!ghost.hidden) {
        ghost.style.left = p.x + "px";
        ghost.style.top = n.y + "px";
        ghost.style.setProperty("--tone", n.color);
      }
    };
    host.onpointerdown = (e) => {
      if (e.button !== 0 || drag) return;
      this.suppressClick = false;
      const a = anchor(e),
        p = xy(e),
        n = a?.n || near(p);
      drag = {
        n,
        point: !!a,
        x: a?.x ?? p.x,
        ox: v.x,
        oy: v.y,
        cx: e.clientX,
        cy: e.clientY,
      };
      if (!a) {
        e.preventDefault();
        host.setPointerCapture(e.pointerId);
        host.focus({ preventScroll: true });
      }
    };
    host.onpointermove = (e) => {
      if (!drag) return hover(e);
      const { n, x, cx, cy, ox, oy } = drag;
      const dx = e.clientX - cx,
        dy = e.clientY - cy;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      this.suppressClick = true;
      if (!host.hasPointerCapture(e.pointerId))
        host.setPointerCapture(e.pointerId);
      ghost.hidden = true;
      if (!n) {
        v.x = ox + dx;
        v.y = oy + dy;
        this.transform();
        return;
      }
      const p = xy(e),
        dest = near(p, 24);
      drag.dest =
        n.item && dest && dest !== n && Math.abs(x - n.tip.x) < 1 ? dest : null;
      const bx = Math.max(x + 62, p.x),
        by = drag.dest?.y ?? p.y;
      const mid = (x + bx) / 2;
      host.classList.add("drawing");
      preview.setAttribute("stroke", drag.dest?.color || n.color);
      preview.setAttribute(
        "d",
        "M " +
          x +
          " " +
          n.y +
          " C " +
          mid +
          " " +
          n.y +
          " " +
          mid +
          " " +
          by +
          " " +
          bx +
          " " +
          by,
      );
      ghost.hidden = false;
      ghost.style.left = bx + "px";
      ghost.style.top = by + "px";
      ghost.style.setProperty("--tone", drag.dest?.color || n.color);
    };
    host.onpointerup = (e) => {
      if (!drag) return;
      const { n, point, x, moved, dest } = drag,
        p = xy(e);
      drag = null;
      clear();
      if (!n) return;
      if (!moved) {
        if (point) return;
        if (n.empty) {
          canvasData(n.key).commits.push({
            title: "Initial commit",
            done: false,
            x,
          });
          changedPlan();
        } else milestone(n.key, -1, x);
        return;
      }
      if (dest) {
        guard(() => this.merge(n, dest, Math.max(x + 72, p.x)));
      } else if (Math.abs(p.y - n.y) > 42) {
        if (n.empty) {
          toast("Click the line to create an initial commit first.");
          return;
        }
        if (near(p, 24)) {
          toast("Drag the last point of a branch to merge.");
          return;
        }
        const phase =
          n.item?.phase ||
          Math.max(
            1,
            ...(this.merges || [])
              .filter((m) => m.dest === n && m.at <= x + 1)
              .map((m) => m.phase + 1),
          );
        editItem("", n.base, undefined, phase);
        $("itemName").fork = {
          base: n.base,
          coords: [x, Math.max(x + 72, p.x), p.y],
        };
      }
    };
    host.onpointercancel = () => {
      drag = null;
      clear();
    };
    host.onpointerleave = () => {
      if (!drag) clear();
    };
    host.onkeydown = (e) => {
      if (e.key === "Escape") host.onpointercancel();
    };
    host.onwheel = (e) => {
      e.preventDefault();
      clear();
      const r = host.getBoundingClientRect();
      this.zoom(
        e.deltaY > 0 ? 0.88 : 1 / 0.88,
        e.clientX - r.left,
        e.clientY - r.top,
      );
    };
  }
  paint() {
    this.transform();
    for (const n of this.cards.values())
      n.el.classList.toggle("picked", n.item?.id === this.options.selected);
  }
  reset(fit = false) {
    const { w, h, top } = this.bounds;
    const scale = fit
      ? Math.max(
          0.05,
          Math.min(
            1,
            (this.host.clientWidth - 24) / w,
            (this.host.clientHeight - 16) / h,
          ),
        )
      : 1;
    Object.assign(this.view, {
      scale,
      x: (this.host.clientWidth - w * scale) / 2 + 74 * scale,
      y: (this.host.clientHeight - h * scale) / 2 - top * scale,
    });
    this.paint();
  }
}
