"use strict";
let pendingApply;
let timelineMode = true;
function trunkName() {
  const names = branchNames();
  return (
    ["main", "master"].find((n) => names.includes("refs/heads/" + n)) ||
    ["main", "master"].find(
      (n) =>
        names.includes("refs/remotes/origin/" + n) ||
        plan?.canvas?.["base:" + n] ||
        plan?.items.some((i) => i.base === n),
    ) ||
    (snap.branch === "refs/heads/master" ? "master" : "main")
  );
}
const lastPhase = () => Math.max(1, ...plan.items.map((i) => i.phase || 1));
const itemById = (id) => plan?.items.find((i) => i.id === id);
const baseName = (i) =>
  i.base.startsWith("item:")
    ? itemById(i.base.slice(5))?.name
    : i.base === "virtual"
      ? "Future base"
      : i.base;
const blankPlan = () => ({
  schema: 1,
  id: "",
  revision: 0,
  title: "New plan",
  description: "",
  release: null,
  project: proj?.id || null,
  items: [],
});
function startPlan(p, changed = false) {
  if (!proj) {
    snap = {};
    rows = [];
    views = {};
    loading = false;
  }
  screen = "plan";
  timelineMode = true;
  plan = structuredClone(p);
  dirty = changed;
  selectedPlan = plan.items[0]?.id || "";
  views.plan = {};
  views.timeline = {};
  pendingApply = null;
  closePanel();
  renderProject();
}
function planCards() {
  const milestones = Object.values(plan.canvas || {}).flatMap((n) => n.commits);
  const i = itemById(selectedPlan),
    assigned = plan.items.filter((x) => x.owner?.trim()).length;
  const created = i && snap.refs?.["refs/heads/" + i.name];
  const moved =
    i?.pinned && snap.refs?.["refs/heads/" + baseName(i)] !== i.pinned;
  return `<div class="card stack"><span class="eyebrow">Plan summary</span><h2>${esc(plan.release || plan.title)}</h2><p>${esc(plan.description || "Draft the branch structure before work starts.")}</p>
 ${metrics([
   ["Planned branches", plan.items.length],
   ["Assigned", assigned],
   ["Unassigned", plan.items.length - assigned],
   [
     "Commits done",
     milestones.filter((c) => c.done).length + " / " + milestones.length,
   ],
 ])}</div>
 <div class="card stack">${
   i
     ? `<div class="between"><span class="eyebrow">Planned branch</span><span class="badge ${created || i.completed ? "" : "draft"}">${i.completed ? "Complete" : created ? "Ref exists" : moved ? "Base moved" : "Proposed"}</span></div>
 <h3>${esc(i.name)}</h3><p>${esc(i.notes || "")}</p>
 ${facts([
   ["Base branch", baseName(i)],
   ["Phase", i.phase || 1],
   ["Planned PR", i.mergeTarget ? "Into " + i.mergeTarget : "Keep open"],
   ["Owner", i.owner || "Unassigned"],
   [
     "Target",
     i.date
       ? new Date(i.date + "T00:00:00").toLocaleDateString("en-US", {
           month: "short",
           day: "2-digit",
         })
       : "No target",
   ],
 ])}
 ${btn("editBranch", "Edit branch plan", "arrow-right", "outline", i.id)}
 ${btn("milestone", "Add planned commit", "plus", "outline", "item:" + i.id)}`
     : `<h3>Start on ${esc(trunkName())}</h3><p>Click the line to add a commit. Drag a point into empty space to branch. Drag the last point back to the main line to plan a merge.</p>${btn("addBranch", "Add planned branch", "plus")}`
 }</div>
 ${btn("planMenu", "This plan won’t change the live repository.", "branch", "notice draft")}`;
}
function editItem(id, from, position, phase = lastPhase()) {
  const i = itemById(id),
    branches = branchNames()
      .filter((k) => k.startsWith("refs/heads/"))
      .map(refLabel);
  const bases = branches.map((n) => [n, n]);
  if (!branches.includes(trunkName()))
    bases.push([trunkName(), trunkName() + " · planned base"]);
  bases.push(["virtual", "Future base · bind later"]);
  for (const p of plan.items)
    if (p !== i) bases.push(["item:" + p.id, p.name + " · planned"]);
  if (i && !bases.some(([k]) => k === i.base))
    bases.unshift([i.base, i.base + " · unavailable"]);
  const initial =
    from ||
    i?.base ||
    plan.items.find(
      (p) => (p.phase || 1) === phase && !p.base.startsWith("item:"),
    )?.base ||
    trunkName() ||
    branches[0] ||
    "virtual";
  if (from && !bases.some(([key]) => key === from)) bases.unshift([from, from]);
  const deps = plan.items.filter((x) => x !== i);
  modal(
    i ? "Edit branch plan" : "Add planned branch",
    `
 ${field("Branch name", "itemName", i?.name, "feature/usage-export")}
 ${choose("Base branch", "itemBase", bases, initial)}
 <div class="two">${field("Phase", "itemPhase", i?.phase || (i ? 1 : phase), "", "number")}${field("Planned PR target", "mergeTarget", i?.mergeTarget, "Leave open")}</div>
 <small>Leave the target blank to keep the branch open. Planned PRs are draft only.</small>
 <div id="pinField"></div>
 <div class="two">${field("Owner", "owner", i?.owner, "Unassigned") + field("Target date", "date", i?.date, "", "date")}</div>
 <label>Description<textarea id="notes" placeholder="What belongs on this branch?">${esc(i?.notes)}</textarea></label>
 <details ${i?.dependencies?.length ? "open" : ""}><summary>Dependencies and completion</summary><div class="stack">
 ${deps.length ? "<p>Wait for these items to be marked complete</p>" : ""}
 ${deps.map((x) => `<label class="check"><input type="checkbox" name="dependency" value="${esc(x.id)}" ${i?.dependencies?.includes(x.id) ? "checked" : ""}>${esc(x.name)}</label>`).join("")}
 ${check("Mark work complete", "done", i?.completed)}</div></details>
 <div class="actions cluster">${i ? btn("removeItem", "Remove", "trash-2", "danger", i.id) : ""}${btn("close", "Cancel")}${btn("commitItem", i ? "Save changes" : "Add branch", "check", "primary", id || "")}</div>`,
  );
  function pinField() {
    const sha = snap.refs?.["refs/heads/" + val("itemBase")],
      old = i?.base === val("itemBase") && i.pinned;
    $("pinField").innerHTML = sha
      ? check("Pin to " + sha.slice(0, 10), "pin", !!old) +
        (old && old !== sha
          ? `<p class="error">The old base was ${esc(old.slice(0, 10))}. Saving will use the new tip.</p>`
          : "")
      : "";
  }
  pinField();
  $("itemName").dropPosition = position;
  $("itemBase").onchange = pinField;
  $("itemName").focus();
}
function changedPlan() {
  dirty = true;
  pendingApply = null;
  closePanel();
  renderProject();
}
async function commitItem(id) {
  const item = {
    id: id || crypto.randomUUID(),
    name: val("itemName"),
    base: val("itemBase"),
    owner: val("owner") || null,
    date: val("date") || null,
    notes: val("notes"),
    mergeTarget: val("mergeTarget") || null,
    phase: Number(val("itemPhase")),
    dependencies: Array.from(
      document.querySelectorAll('[name="dependency"]:checked'),
      (n) => n.value,
    ),
    completed: $("done").checked,
    pinned: $("pin")?.checked
      ? snap.refs["refs/heads/" + val("itemBase")]
      : null,
  };
  if (!item.name) throw Error("Enter a branch name.");
  if (!Number.isInteger(item.phase) || item.phase < 1 || item.phase > 256)
    throw Error("Choose phase 1 to 256.");
  const items = id
    ? plan.items.map((x) => (x.id === id ? item : x))
    : [...plan.items, item];
  const request = modalId;
  await raw("validate", { plan: { ...plan, items } });
  if (request !== modalId) return;
  plan.items = items;
  if ($("itemName").fork && $("itemName").fork.base === item.base)
    canvasData("item:" + item.id).fork = $("itemName").fork.coords;
  if ($("itemName").dropPosition)
    canvasData("item:" + item.id).position = $("itemName").dropPosition;
  selectedPlan = item.id;
  changedPlan();
  graph.locate(item.id);
}
async function savePlan() {
  if (busy) throw Error("A save is in progress");
  busy = true;
  const copy = JSON.stringify(plan);
  try {
    const result = await raw("save", { plan });
    db.plans[result.id] = result;
    if (copy === JSON.stringify(plan)) {
      plan = result;
      dirty = false;
      renderProject();
      toast("Draft saved locally");
    } else if (plan) {
      plan.id = result.id;
      plan.revision = result.revision;
      dirty = true;
      footer();
    }
  } finally {
    busy = false;
  }
}
async function leavePlan() {
  if (!dirty) return true;
  const r = await confirmBox(
    "Unsaved changes",
    "Save your draft before leaving?",
    "Save draft",
    "Discard",
  );
  if (r === "accept") {
    await savePlan();
    return !dirty;
  }
  if (r === "other") {
    dirty = false;
    return true;
  }
  return false;
}
function editPlan(p = plan, newDraft = false) {
  modal(
    newDraft ? "New plan" : "Plan details",
    `${field("Plan name", "planTitle", p.title, "Release 2.8 plan")}
 ${field("Target release", "release", p.release, "Release 2.8")}
 <label>Purpose<textarea id="description">${esc(p.description)}</textarea></label>
 ${choose("Repository", "binding", [["", "Plan without a repository"], ...db.projects.map((r) => [r.id, label(r) + " · " + subtitle(r)])], p.project)}
 <div class="cluster actions">${btn("close", "Cancel")}${btn("setPlan", newDraft ? "Create plan" : "Save changes", "check", "primary", newDraft ? "new" : "")}</div>`,
  );
  $("planTitle").select();
}
async function setPlan(mode) {
  if (!val("planTitle")) throw Error("Enter a plan name.");
  if (mode && dirty && !(await leavePlan())) return;
  const p = {
    ...(mode ? blankPlan() : plan),
    project: val("binding") || null,
    title: val("planTitle"),
    release: val("release") || null,
    description: val("description"),
  };
  const switchProject = proj?.id !== p.project;
  proj = db.projects.find((r) => r.id === p.project) || null;
  if (switchProject) {
    snap = {};
    rows = [];
    filter = [];
    views = {};
    cursor = null;
    selected = "";
    period = "all";
    hosted = {};
    stats = {};
  }
  startPlan(p, true);
  if (switchProject && proj) await refresh();
}
function planMenu() {
  const drafts = Object.values(db.plans).filter(
    (p) => p.project === (proj?.id || null),
  );
  modal(
    "Plan actions",
    `<div class="cluster">${btn("editPlan", "Plan details", "pencil") + btn("newPlan", "New", "plus") + btn("duplicate", "Duplicate", "copy")}</div>
 <div class="cluster">${btn("importPlan", "Import", "upload") + btn("exportPlan", "Export", "download") + btn("arrangePlan", "Auto-arrange", "git-fork")}</div>
 <div class="card stack"><h4>Create branches</h4><p>Review selected refs before making any change. Saving a draft never publishes it.</p>${btn("routes", "Review branches", "git-branch", "primary")}</div>
 <h4>Saved plans</h4><div class="scroll">${drafts.map((p) => listing("loadPlan", p.id, p.title, p.items.length + " branches · revision " + p.revision, "branch")).join("") || info("No saved plans for this project.")}</div>`,
  );
}

async function routes() {
  if (!plan.items.length) throw Error("Add a planned branch first.");
  if (!proj)
    throw Error("Bind this plan to a repository in Plan details first.");
  if (dirty || !plan.revision) {
    if (
      !(await confirmAction(
        "Save draft first?",
        "The preview uses the saved revision.",
        "Save draft",
      ))
    )
      return;
    await savePlan();
  }
  const choices = [];
  if (proj.path) {
    choices.push(["local", "Create locally"]);
    if (snap.remotes?.length)
      choices.push(["publish", "Publish existing local branches"]);
  }
  if (proj.github) choices.push(["github", "Create directly on GitHub"]);
  modal(
    "Review branches",
    `${choose("Destination", "route", choices)}
 <div id="remoteBox" hidden>${choose("Remote", "pubRemote", snap.remotes || [])}</div>
 <p>Branches start from current Git refs. Planned merges and commits are never executed. Wait for earlier PRs to merge before creating later phases.</p>
 <div class="stack scroll">${plan.items.map((i) => `<label class="check"><input type="checkbox" name="selected" value="${esc(i.id)}" ${i.id === selectedPlan ? "checked" : ""}>${esc(i.name)} ← ${esc(baseName(i))}</label>`).join("")}</div>
 ${btn("previewPlan", "Preview selected", "arrow-right", "primary")}`,
  );
  $("route").onchange = () => {
    $("remoteBox").hidden = val("route") !== "publish";
  };
}
async function previewPlan() {
  const request = modalId;
  const r = await call("preview", {
    route: val("route"),
    remote: val("pubRemote"),
    planId: plan.id,
    selected: Array.from(
      document.querySelectorAll('[name="selected"]:checked'),
      (i) => i.value,
    ),
  });
  if (request !== modalId || !$("panel").open) return;
  pendingApply = r;
  const title = {
    local: "Create local branches",
    publish: "Publish branches",
    github: "Create GitHub branches",
  }[r.route];
  modal(
    title,
    `<code>${esc(r.destination)}</code>${r.account ? info("Signed in as " + r.account[1]) : ""}
 ${r.rows.map((i) => `<div class="card stack"><h4>${esc(i.name)}</h4><code>${esc(i.base)} · ${esc(i.oid)}</code></div>`).join("")}
 ${info(r.route === "local" ? "Your checkout stays unchanged. Publishing is a separate action." : "This action writes to the remote repository.")}
 <div class="cluster actions">${btn("routes", "Back")}${btn("apply", title, "check", "primary")}</div>`,
  );
}
async function applyPlan() {
  if (!pendingApply) return;
  const { token, route } = pendingApply;
  pendingApply = null;
  const r = await call("apply", { confirmed: true, token });
  const content =
    route === "github"
      ? r
          .map((i) =>
            listing(
              "viewPlanItem",
              i.name,
              i.name,
              i.result.state + " " + (i.result.error || i.result.reason || ""),
              "branch",
            ),
          )
          .join("")
      : route === "publish"
        ? `<h3>${r.ok ? "Published" : "Publication failed"}</h3><pre>${esc(r.stdout + r.stderr)}</pre>`
        : r.created
            .map((i) => info(i.name + " created at " + i.oid.slice(0, 10)))
            .join("");
  modal("Branch results", content + btn("close", "Done", "check", "primary"));
  await refresh();
}
Object.assign(actions, {
  blank: () => editPlan(blankPlan(), true),
  planning: () => {
    if (screen === "plan") return;
    startPlan(
      plan ||
        Object.values(db.plans).find((p) => p.project === proj.id) ||
        blankPlan(),
    );
  },
  repo: async () => {
    if (screen === "repo") return;
    if (!proj) return editPlan();
    if (!(await leavePlan())) return;
    plan = db.plans[plan.id] || null;
    screen = "repo";
    renderProject();
  },
  addBranch: () => editItem(),
  toggleTimeline: () => {
    timelineMode = !timelineMode;
    if (!timelineMode) views.plan = {};
    else views.timeline = {};
    renderProject();
  },
  nextPhase: () => {
    const previous = plan.items.filter((i) => (i.phase || 1) === lastPhase());
    const target = previous
      .map((i) => i.mergeTarget)
      .find((name) => name && !plan.items.some((p) => p.name === name));
    editItem(
      "",
      target || previous.find((i) => !i.base.startsWith("item:"))?.base,
      undefined,
      plan.items.length ? lastPhase() + 1 : 1,
    );
  },
  editBranch: (id) => editItem(id),
  commitItem,
  removeItem: async (id) => {
    const dep = plan.items.find(
      (x) => x.base === "item:" + id || x.dependencies?.includes(id),
    );
    if (dep) throw Error("Change the dependency on " + dep.name + " first.");
    if (
      await confirmAction("Remove planned branch?", itemById(id).name, "Remove")
    ) {
      plan.items = plan.items.filter((i) => i.id !== id);
      if (plan.canvas) delete plan.canvas["item:" + id];
      selectedPlan = plan.items[0]?.id;
      changedPlan();
    }
  },
  save: savePlan,
  planMenu,
  editPlan: () => editPlan(),
  setPlan,
  newPlan: () => editPlan(blankPlan(), true),
  duplicate: () =>
    startPlan(
      { ...plan, id: "", revision: 0, title: plan.title + " copy" },
      true,
    ),
  loadPlan: async (id) => {
    if (await leavePlan()) startPlan(db.plans[id]);
  },
  importPlan: () => $("upload").click(),
  exportPlan: async () => {
    const p = await raw("export", { plan });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(p, null, 2)], { type: "application/json" }),
    );
    a.download = "branchline-plan.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  },
  routes,
  previewPlan,
  apply: applyPlan,
  viewPlanItem: (name) => {
    closePanel();
    selectedPlan = plan.items.find((i) => i.name === name)?.id;
    renderProject();
  },
});
$("upload").onchange = () =>
  guard(async () => {
    const f = $("upload").files[0];
    $("upload").value = "";
    if (!f) return;
    if (f.size > 1048576) throw Error("Maximum plan size is 1 MiB");
    const imported = await raw("import", { raw: await f.text() });
    if (!(await leavePlan())) return;
    proj = null;
    startPlan(imported, true);
    editPlan();
  });
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
