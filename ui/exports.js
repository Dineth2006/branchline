"use strict";

actions.exportPlan = () =>
  modal(
    "Export plan",
    listing(
      "planImage",
      "",
      "Graph image · PNG",
      "Auto-arranged timeline for reports and proposals. Your draft layout stays unchanged.",
      "branch",
    ) +
      listing(
        "planBrief",
        "",
        "AI brief · Markdown",
        "Phases, owners, dependencies, planned commits, progress and pull requests. Review notes before sharing.",
        "file-text",
      ) +
      listing(
        "planTemplate",
        "",
        "Branchline template · JSON",
        "Import into Branchline as a new draft. Completion flags reset.",
        "download",
      ) +
      info("Exports include unsaved edits. Files are saved locally."),
  );

async function saveExport(name, format, data) {
  const token = modalId;
  const saved = await raw("saveExport", {
    name: name.replace(/\s+/g, "-"),
    format,
    data,
  });
  if (!saved) return;
  if (token === modalId && $("panel").open) closePanel();
  toast(format.toUpperCase() + " saved");
}

actions.planTemplate = async () => {
  const p = await raw("export", { plan });
  const data = JSON.stringify(p);
  if (new Blob([data]).size > 1024 * 1024)
    throw Error(
      "This template exceeds the 1 MiB import limit. Split the plan before exporting.",
    );
  await saveExport(p.title, "json", data);
};

function planBrief(timeline) {
  const lines = [
    "# " + plan.title,
    "",
    "Branchline planning snapshot. Checkboxes show manually tracked progress. Planned commits and pull requests do not imply Git operations have taken place.",
    "",
  ];
  if (plan.release) lines.push("Target release — " + plan.release, "");
  if (plan.description) lines.push(plan.description, "");
  const tasks = (n) => {
    for (const c of plan.canvas?.[n.key]?.commits || [])
      lines.push("- [" + (c.done ? "x" : " ") + "] " + c.title);
    lines.push("");
  };
  const nodes = [...timeline.cards.values()];
  for (const n of nodes.filter((n) => !n.item)) {
    lines.push("## Base branch — " + n.name, "");
    tasks(n);
  }
  for (const { phase, group } of timeline.phases) {
    lines.push("## Phase " + phase, "");
    for (const n of group) {
      const i = n.item;
      lines.push(
        "### " + n.name,
        "",
        "- Base — " + baseName(i),
        "- Status — " + (i.completed ? "complete" : "open"),
        "- Owner — " + (i.owner || "unassigned"),
      );
      if (i.date) lines.push("- Due — " + i.date);
      if (i.pinned) lines.push("- Pinned base — " + i.pinned);
      if (i.dependencies?.length)
        lines.push(
          "- Depends on — " +
            i.dependencies.map((id) => itemById(id).name).join(", "),
        );
      if (i.mergeTarget)
        lines.push(
          "- Planned pull request — " + n.name + " → " + i.mergeTarget,
        );
      if (i.notes) lines.push("", i.notes);
      lines.push("");
      tasks(n);
    }
  }
  // Keep main-line work interleaved with the forks and merges it surrounds.
  const events = [];
  for (const n of nodes) {
    if (n.item)
      events.push([n.x, "Fork " + n.name + " from " + baseName(n.item)]);
    n.points.forEach((p, i) =>
      events.push([p.x, n.name + " — " + plan.canvas[n.key].commits[i].title]),
    );
  }
  for (const m of timeline.merges || [])
    events.push([m.at, "Merge " + m.source.name + " → " + m.dest.name]);
  if (events.length) {
    lines.push(
      "## Timeline",
      "",
      "Steps in the same column can overlap. Explicit dependencies still apply.",
      "",
    );
    let last,
      column = 0;
    for (const [x, text] of events.sort((a, b) => a[0] - b[0])) {
      if (last !== x) column++;
      lines.push("- " + column + " · " + text);
      last = x;
    }
  }
  return lines.join("\n") + "\n";
}
actions.planBrief = () =>
  saveExport(plan.title + "-brief", "md", planBrief(planTimeline()));

function fitLabel(c, text, width) {
  if (c.measureText(text).width <= width) return text;
  let s = text.slice(0, Math.ceil(width / 4));
  while (s && c.measureText(s + "…").width > width) s = s.slice(0, -1);
  return s + "…";
}

// Render the complete graph at print resolution without changing pan or zoom.
function graphImage(title, subtitle, width, height, draw) {
  const w = Math.max(800, width + 80),
    h = height + 144;
  const scale = Math.min(
    2,
    16384 / w,
    16384 / h,
    Math.sqrt(16000000 / (w * h)),
  );
  if (scale < 0.25)
    throw Error(
      "The graph is too large for a readable PNG. Use a smaller history range or split the plan.",
    );
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const c = canvas.getContext("2d");
  if (!c) throw Error("Not enough memory for this image.");
  c.scale(scale, scale);
  c.fillStyle = "#101722";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#ff9467";
  c.font = "600 13px Plex, monospace";
  c.fillText("BRANCHLINE", 36, 33);
  c.fillStyle = "#f3f6ff";
  c.font = "bold 26px Inter, sans-serif";
  c.fillText(fitLabel(c, title, w - 72), 36, 70);
  c.fillStyle = "#b4c4db";
  c.font = "14px Inter, sans-serif";
  c.fillText(fitLabel(c, subtitle, w - 72), 36, 96);
  c.fillStyle = "#314053";
  c.fillRect(36, 115, w - 72, 1);
  c.translate((w - width) / 2, 128);
  draw(c);
  const data = canvas.toDataURL("image/png").split(",")[1];
  canvas.width = canvas.height = 0;
  if (!data) throw Error("Could not encode the image.");
  return data;
}

actions.exportRepo = () => {
  const { layout } = graph;
  const summary = [
    filter.length ? "Selected branches" : "All branches",
    spanText(),
    layout.nodes.length + " loaded commits",
    "Older → Newer",
  ].join("   ·   ");
  const data = graphImage(
    label(proj),
    summary,
    layout.width,
    layout.height + 64,
    (c) => {
      const print = Object.assign(Object.create(BranchCanvas.prototype), {
        ctx: c,
        layout,
        view: { x: 0, y: 32, scale: 1 },
        w: layout.width,
        h: layout.height + 64,
        options: {},
        exporting: true,
      });
      print.paint();
    },
  );
  return saveExport(label(proj) + "-history", "png", data);
};

actions.planImage = () => {
  const t = new PhaseTimeline(
      document.createElement("div"),
      true,
      arrangedCanvas(planTimeline()),
    ),
    { w, h, top } = t.bounds;
  const summary = [
    "Branch plan",
    plan.release,
    plan.items.length + " planned branches",
    (t.merges?.length || 0) + " planned PRs",
  ]
    .filter(Boolean)
    .join("   ·   ");
  const data = graphImage(plan.title, summary, w, h, (c) => {
    c.translate(74, -top);
    c.lineCap = "round";
    for (const { phase, start, end } of t.phases) {
      c.fillStyle = "#344257";
      c.fillRect(start, top + 30, end - start - 8, 1);
      c.fillStyle = "#bacce4";
      c.font = "600 13px Plex, monospace";
      c.fillText("PHASE " + phase, start, top + 21);
    }
    c.lineWidth = 3;
    for (const n of t.cards.values())
      if (!n.closed) {
        c.strokeStyle = n.color;
        c.beginPath();
        c.moveTo(n.x, n.y);
        c.lineTo(w - 112, n.y);
        c.stroke();
      }
    for (const path of t.svg.querySelectorAll("path[d]")) {
      if (path === t.preview) continue;
      c.strokeStyle = path.getAttribute("stroke");
      c.stroke(new Path2D(path.getAttribute("d")));
    }
    for (const el of t.world.querySelectorAll(".phasePoint")) {
      const { n, x } = el.anchor,
        y = n.y,
        color = el.style.getPropertyValue("--tone");
      const commit = el.classList.contains("step"),
        done = el.classList.contains("done");
      c.beginPath();
      if (el.classList.contains("merge")) {
        c.moveTo(x, y - 8);
        c.lineTo(x + 8, y);
        c.lineTo(x, y + 8);
        c.lineTo(x - 8, y);
        c.closePath();
      } else c.arc(x, y, commit ? 5 : 7, 0, 2 * Math.PI);
      c.fillStyle = commit && !done ? "#101722" : color;
      c.fill();
      c.strokeStyle = color;
      c.stroke();
      c.font = commit ? "13px Inter, sans-serif" : "bold 13px Plex, monospace";
      c.textAlign = "center";
      const name = el.querySelector("span").textContent;
      const text = fitLabel(c, (done ? "✓ " : "") + name, 122);
      const baseline = y + (commit ? 32 : -22);
      const width = c.measureText(text).width + 10;
      c.fillStyle = "#101722";
      c.beginPath();
      c.roundRect(x - width / 2, baseline - 14, width, 20, 4);
      c.fill();
      c.fillStyle = commit ? "#edf3fc" : color;
      c.fillText(text, x, baseline);
    }
  });
  return saveExport(plan.title + "-plan", "png", data);
};
