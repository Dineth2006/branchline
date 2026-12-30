"use strict";
const $ = (id) => document.getElementById(id);
const val = (id) => $(id)?.value.trim() || "";
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name) =>
  name
    ? `<svg class="ico" viewBox="0 0 24 24" stroke-width="1.85" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${name === "branch" ? '<path d="M5 21V4m0 10h7q7 0 7-7V3"/>' : window.lucidePaths[name] || ""}</svg>`
    : "";
const btn = (act, text = "", ico = "", cls = "outline", id = "", title = "") =>
  `<button type="button" data-act="${act}" data-id="${esc(id)}" class="${cls}" ${title ? `aria-label="${esc(title)}" title="${esc(title)}"` : ""}>${icon(ico)}${esc(text)}</button>`;
const ib = (act, ico, label, id = "") => btn(act, "", ico, "icon", id, label);
const options = (list, selected) =>
  list
    .map((i) => {
      const [key, label] = Array.isArray(i) ? i : [i, i];
      return `<option value="${esc(key)}" ${key == selected ? "selected" : ""}>${esc(label)}</option>`;
    })
    .join("");
const field = (label, id, initial = "", placeholder = "", type = "text") =>
  `<label>${esc(label)}<input id="${id}" type="${type}" value="${esc(initial)}" placeholder="${esc(placeholder)}"></label>`;
const choose = (label, id, list, selected) =>
  `<label>${esc(label)}<select id="${id}">${options(list, selected)}</select></label>`;
const check = (label, id, checked = false) =>
  `<label class="check"><input id="${id}" type="checkbox" ${checked ? "checked" : ""}>${esc(label)}</label>`;
const facts = (items) =>
  `<dl class="facts">${items.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v ?? "—")}</dd>`).join("")}</dl>`;
const metrics = (items) =>
  `<div class="metrics">${items.map(([k, v]) => `<div><b>${esc(v?.toLocaleString() ?? "—")}</b><small>${esc(k)}</small></div>`).join("")}</div>`;
const actions = {},
  raw = (op, q = {}) => window.__TAURI__.core.invoke("request", { op, q });
let db = { projects: [], plans: {} },
  proj = null,
  screen = "picker",
  plan = null,
  dirty = false,
  selected = "",
  selectedPlan = "",
  snap = {},
  rows = [],
  cursor = null,
  stats = {},
  hosted = {},
  overviewSeq = 0,
  period = "all",
  custom = {},
  filter = [],
  graph,
  previewSeq = 0,
  seq = 0,
  connected = false,
  notice = "",
  summaryError = "",
  ready = false;
let views = {},
  timer,
  modalId = 0,
  pickerId = "",
  filterText = "",
  busy = false,
  graphError = "",
  loading = false;
const call = (op, q = {}) => raw(op, { project: proj?.id, ...q });
const label = (p) =>
  p?.title ||
  p?.path?.split(/[\\/]/).pop() ||
  p?.github?.split("/")[1] ||
  "Untitled project";
const subtitle = (p) =>
  p?.github?.replace("/", " / ") ||
  p?.path?.replace(/^\\\\\?\\/, "") ||
  "Local plan";
const workspace = () =>
  proj?.github?.split("/")[0] || localStorage.workspace || "My workspace";
const day = (t) =>
  new Date(t * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
const stamp = (t) =>
  new Date(t * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const ago = (t) => {
  if (!t) return "Not opened";
  const m = Math.max(0, Math.floor((Date.now() / 1000 - t) / 60));
  return m < 1
    ? "Just now"
    : m < 60
      ? m + " min ago"
      : m < 1440
        ? Math.floor(m / 60) + " hr ago"
        : m < 2880
          ? "Yesterday"
          : Math.floor(m / 1440) + " days ago";
};
const pad = (n) => String(n).padStart(2, "0");
const info = (text) => `<p>${esc(text)}</p>`;
const listing = (act, id, title, detail = "", ico = "") =>
  `<button class="item" data-act="${act}" data-id="${esc(id)}">${icon(ico)}<span class="grow">${esc(title)}<small>${esc(detail)}</small></span>${icon("chevron-right")}</button>`;
function theme() {
  document.documentElement.dataset.theme = localStorage.theme || "light";
}
function toast(text) {
  clearTimeout(timer);
  $("toast").textContent = text;
  $("toast").hidden = false;
  timer = setTimeout(() => ($("toast").hidden = true), 5500);
}
function fail(error) {
  if (error?.name === "AbortError") return;
  const msg = String(error?.message || error);
  if ($("panel").open && $("issue")) {
    $("issue").textContent = msg;
    $("issue").hidden = false;
    $("panel").scrollTop = 0;
  } else toast(msg);
}
async function guard(fn) {
  try {
    return await fn();
  } catch (error) {
    fail(error);
  }
}
const detached = window.branchlineReview;
function modal(title, body, cls = "") {
  const panel = $("panel");
  modalId++;
  const expandable =
    !detached &&
    cls === "drawer" &&
    ["Commit details", "Compare revisions"].includes(title);
  const large =
    expandable && panel.open && panel.classList.contains("expanded");
  panel.className = large ? "drawer expanded" : cls;
  const controls = expandable
    ? ib(
        "expandDetails",
        large ? "panels-top-left" : "maximize",
        large ? "Return to side panel" : "Expand to popup",
      ) + ib("openReview", "external-link", "Open in new window")
    : "";
  panel.innerHTML = `<div class="modalhead between"><h2>${esc(title)}</h2><div class="line">${controls}${ib("close", "x", "Close")}</div></div><div class="content stack"><div class="error" id="issue" hidden></div>${body}</div>`;
  const popOut = panel.querySelector('[data-act="openReview"]');
  if (popOut && !$("target")) popOut.disabled = true;
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
  return modalId;
}
function closePanel() {
  if ($("panel").open) $("panel").close();
  modalId++;
}
function confirmBox(title, body, accept = "Continue", extra = "") {
  const ask = $("ask");
  ask.innerHTML = `<div class="content stack"><h3>${esc(title)}</h3><div class="code">${esc(body)}</div><form method="dialog" class="cluster actions"><button value="cancel">Cancel</button>${extra ? `<button value="other" class="outline">${esc(extra)}</button>` : ""}<button class="primary" value="accept">${esc(accept)}</button></form></div>`;
  ask.returnValue = "cancel";
  ask.showModal();
  return new Promise((resolve) =>
    ask.addEventListener("close", () => resolve(ask.returnValue), {
      once: true,
    }),
  );
}
async function confirmAction(title, body = "", label = "Continue") {
  return (await confirmBox(title, body, label)) === "accept";
}
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const handler = actions[el.dataset.act];
  if (!handler) return;
  guard(async () => {
    el.disabled = true;
    try {
      await handler(el.dataset.id, el, e);
    } finally {
      el.disabled = false;
    }
  });
});
$("panel").addEventListener("cancel", () => modalId++);
function header() {
  const dark = document.documentElement.dataset.theme === "dark";
  $("bar").innerHTML =
    `<button data-act="home" class="brand text"><span class="mark">${icon("branch")}</span>Branchline</button>
 <div class="crumb"><span class="slash">/</span>${btn("home", "Projects", "", "text")}${screen !== "picker" ? `<span>/</span><span class="truncate">${esc(proj ? label(proj) : plan.title)}</span>` : ""}</div>
 <div class="push">${ib("theme", dark ? "sun" : "moon", dark ? "Use light theme" : "Use dark theme")}${ib("help", "circle-help", "Help and shortcuts")}${btn("settings", workspace(), "", "tinted")}</div>`;
}
function footer() {
  const draft = screen === "plan",
    picker = screen === "picker";
  let text = picker
    ? connected
      ? "GitHub connected"
      : "Local workspace"
    : draft
      ? dirty
        ? "Unsaved draft"
        : plan.revision
          ? "Draft saved locally"
          : "New draft"
      : notice || "Local repository";
  const right = picker
    ? "Workspace  /  " + workspace()
    : draft
      ? "Draft  /  No changes to origin"
      : proj.github
        ? "GitHub  /  " + proj.github
        : "Local  /  " + label(proj);
  $("foot").innerHTML =
    `<button class="text" data-act="${picker ? "settings" : draft ? "planMenu" : "refresh"}"><i class="dot ${draft ? "amber" : picker && !connected ? "neutral" : ""}"></i><span class="truncate">${esc(text)}</span></button><span class="status truncate">${esc(right)}</span>`;
}
function projectList() {
  return [
    ...db.projects,
    ...Object.values(db.plans)
      .filter((p) => !db.projects.some((x) => x.id === p.project))
      .map((p) => ({ id: "draft:" + p.id, title: p.title, draft: p })),
  ].filter((p) =>
    (label(p) + " " + subtitle(p))
      .toLowerCase()
      .includes(filterText.toLowerCase()),
  );
}
const cache = new Map();
function picker() {
  seq++;
  graph?.destroy();
  proj = null;
  screen = "picker";
  plan = null;
  dirty = false;
  filterText = "";
  header();
  footer();
  $("main").innerHTML =
    `<div class="picker"><div class="between intro"><div><div class="eyebrow">Workspace &nbsp;/&nbsp; 01</div><h1>Choose a project</h1><p>Open a repository to explore its history or plan what’s next.</p></div>${btn("addProject", "Add repository", "plus", "primary")}</div>
 <div class="choices"><div class="stack recent"><div class="between"><h3>Recent repositories</h3><span class="status" id="count"></span></div>
 <label class="search">${icon("search")}<input type="search" id="search" placeholder="Search repositories…" aria-label="Search repositories"></label><div id="rows"></div></div><div class="preview stack" id="preview"></div></div></div>`;
  $("search").oninput = () => {
    filterText = val("search");
    renderList();
  };
  $("search").onkeydown = pickerKeys;
  $("rows").onkeydown = pickerKeys;
  renderList();
  $("main").scrollTop = 0;
}
function pickerKeys(e) {
  const list = projectList();
  if (!list.length) return;
  if (["ArrowDown", "ArrowUp"].includes(e.key)) {
    e.preventDefault();
    const i = list.findIndex((p) => p.id === pickerId);
    pickerId =
      list[
        Math.max(
          0,
          Math.min(list.length - 1, i + (e.key === "ArrowUp" ? -1 : 1)),
        )
      ].id;
    const focus = e.target !== $("search");
    renderList();
    if (focus) document.querySelector(".repo.current").focus();
  }
  if (e.key === "Enter" && e.target.tagName !== "BUTTON")
    guard(() => openProject(pickerId));
}
function sample() {
  const coords = [
    [0, 0, 0],
    [1, 0, 1],
    [2, 0, 2],
    [3, 0, 3],
    [4, 0, 4],
    [5, 0, 5],
    [6, 0, 6],
    [7, 0, 7],
    [8, 0, 8],
    [9, 0, 9],
    [10, 1, 7],
    [11, 1, 10],
    [12, 1, 11],
    [13, 2, 3],
    [14, 2, 13],
    [15, 2, 14],
    [16, 2, 15],
    [17, 3, 5],
    [18, 3, 17],
    [19, 3, 18],
  ];
  return coords
    .map(([id, lane, parent]) => ({
      id: id + 1,
      parents: parent ? [parent] : [],
      lane,
    }))
    .reverse();
}
function renderList() {
  const list = projectList(),
    seqNum = ++previewSeq;
  if (!list.find((p) => p.id === pickerId)) pickerId = list[0]?.id;
  $("count").textContent = pad(list.length) + " projects";
  $("rows").innerHTML =
    list
      .map(
        (
          p,
          i,
        ) => `<div role="button" tabindex="0" data-act="selectProject" data-id="${esc(p.id)}" class="repo ${pickerId === p.id ? "current" : ""}" aria-pressed="${pickerId === p.id}">
 <span class="folder ${pickerId === p.id ? "" : "f" + ((i % 3) + 1)}">${icon(pickerId === p.id ? "branch" : "folder")}</span><div class="grow"><h4 class="truncate">${esc(label(p))}</h4><span class="mono truncate">${esc(subtitle(p))}</span></div>
 <div class="stats"><span data-count>${p.draft ? p.draft.items.length + " planned" : cache.get(p.id)?.branches != null ? cache.get(p.id).branches + " branches" : p.path ? "Local" : "GitHub"}</span><small>${p.draft ? "Local draft" : ago(p.opened)}</small></div>${p.draft ? "" : ib("forget", "trash-2", "Remove " + label(p) + " from Branchline", p.id)}${ib("open", "arrow-right", "Open " + label(p), p.id)}</div>`,
      )
      .join("") ||
    `<div class="empty"><h3>${filterText ? "No matching projects" : "Start with a repository"}</h3><p>${filterText ? "Try another name or path." : "Choose a local folder or connect a GitHub repository."}</p>${filterText ? btn("clear", "Clear search") : btn("local", "Add existing repository", "folder-open")}</div>`;
  const p = list.find((x) => x.id === pickerId);
  graph?.destroy();
  $("preview").innerHTML =
    `<div class="between"><span class="eyebrow">${p ? (p.draft ? "Selected draft" : "Selected repository") : "Planning mode"}</span><span class="mono">${p ? pad(list.indexOf(p) + 1) + " / " + pad(list.length) : "Illustration"}</span></div><h2 class="truncate">${esc(p ? label(p) : "Plan before you branch")}</h2>
 <p class="truncate" title="${esc(p ? subtitle(p) : "")}">${esc(p ? subtitle(p) : "Map a release and assign owners before creating a repository.")}</p><div class="stage"><canvas aria-hidden="true"></canvas></div><span class="mono" id="previewStats"></span>
 <div class="between">${p ? btn("open", p.draft ? "Open plan" : "Open repository", "arrow-right", "primary", p.id) : btn("blank", "Start a plan", "plus", "primary")}${p && !p.draft ? ib("manageProject", "ellipsis", "Manage repository", p.id) : ""}</div>`;
  const draw = (commits, summary) => {
    if (seqNum !== previewSeq || screen !== "picker") return;
    graph?.destroy();
    graph = new BranchCanvas(document.querySelector(".preview .stage"), {
      mini: true,
      rows: commits,
      plan: p?.draft,
    });
    $("previewStats").textContent = summary;
  };
  if (!p) {
    draw(sample(), "Saved locally · No Git changes");
    return;
  }
  if (p.draft) {
    draw([], p.draft.items.length + " planned branches");
    return;
  }
  if (!p.path) {
    draw([], "Remote project · Open to load GitHub activity");
    return;
  }
  draw(cache.get(p.id)?.rows || [], "Reading repository…");
  raw("projectPreview", { project: p.id })
    .then(({ history }) => {
      cache.set(p.id, { ...cache.get(p.id), rows: history.rows });
      draw(
        history.rows,
        history.rows.length ? "Reading weekly activity…" : "No commits yet",
      );
      if (seqNum !== previewSeq || screen !== "picker") return;
      return raw("summary", { project: p.id })
        .then((v) => {
          cache.set(p.id, { ...v, rows: history.rows });
          draw(
            history.rows,
            v.branches + " branches  ·  " + v.commits + " commits this week",
          );
          if (seqNum === previewSeq && screen === "picker")
            document.querySelector(".current [data-count]").textContent =
              v.branches + " branches";
        })
        .catch(() => draw(history.rows, "Summary unavailable"));
    })
    .catch(() => draw([], "Preview unavailable · Check repository location"));
}
async function openProject(id) {
  const p = projectList().find((x) => x.id === id);
  if (!p) return;
  pickerId = id;
  previewSeq++;
  graph?.destroy();
  if (p.draft) {
    startPlan(p.draft);
    return;
  }
  proj = p;
  screen = "repo";
  snap = {};
  rows = [];
  stats = {};
  hosted = {};
  filter = [];
  cursor = null;
  views = {};
  selected = "";
  plan = null;
  period = "all";
  notice = "Opening repository…";
  db = await raw("opened", { project: p.id });
  await refresh();
}
async function home() {
  if (screen === "plan" && !(await leavePlan())) return;
  if (term) await stopTerm();
  closePanel();
  picker();
}
function range() {
  if (period === "all") return { since: 0 };
  if (period === "custom") return custom;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - Number(period) + 1);
  return { since: d.getTime() / 1000 };
}
function periodName() {
  return period === "all"
    ? "All history"
    : period === "custom"
      ? "Custom range"
      : `Last ${period} days`;
}
function spanText() {
  const q = range(),
    a = day(q.since),
    b = day((q.until || Date.now() / 1000) - 1);
  return period === "all"
    ? "All history"
    : a + "–" + (a.split(" ")[0] === b.split(" ")[0] ? b.split(" ")[1] : b);
}
const branchNames = () =>
  Object.keys(snap.refs || {}).filter((k) => !k.startsWith("refs/tags/"));
function overviewTime() {
  if (!hosted.asOf) return "";
  return (
    "<small>" +
    (hosted.error ? "Cached GitHub activity" : "GitHub updated") +
    " · " +
    esc(stamp(Date.parse(hosted.asOf) / 1000)) +
    "</small>"
  );
}
async function refresh(more = false, requestGithub = false) {
  const version = ++seq;
  loading = true;
  graphError = "";
  summaryError = "";
  if (!more) {
    rows = [];
    cursor = null;
    stats = {};
    hosted = {};
  }
  renderProject();
  const current = () => seq === version && screen !== "picker";
  const interval = range();
  if (proj?.github && (!db.low || !proj.path || requestGithub)) {
    const request = ++overviewSeq;
    call("overview", interval)
      .then((v) => {
        if (!current() || request !== overviewSeq) return;
        hosted = v.stale ? { ...v.stale, error: v.error } : v;
        renderSide();
      })
      .catch((e) => {
        if (current() && request === overviewSeq) {
          hosted = { error: String(e) };
          renderSide();
        }
      });
  }
  if (proj?.path && !more) {
    call("summary", interval)
      .then((v) => {
        if (current()) {
          stats = v;
          renderSide();
        }
      })
      .catch((e) => {
        if (current()) {
          summaryError = String(e);
          renderSide();
        }
      });
  }
  try {
    if (proj?.path) {
      const [s, r] = await Promise.all([
        more ? snap : call("snapshot"),
        call("graph", {
          branches: filter,
          limit: db.low ? 100 : 250,
          ...interval,
          cursor: more ? cursor : null,
        }),
      ]);
      if (!current()) return;
      snap = s;
      rows = more ? [...rows, ...r.rows] : r.rows;
      cursor = r.cursor;
      if (!rows.some((c) => c.id === selected))
        selected = rows.find((c) => c.id === snap.head)?.id || rows[0]?.id;
      notice = s.fetchHeadModified
        ? "Last fetch " + ago(Date.parse(s.fetchHeadModified) / 1000)
        : s.remotes.length
          ? "Local snapshot · No recent fetch"
          : "Local repository";
    } else if (proj) {
      const refs = await call("branches");
      if (!current()) return;
      snap = { refs };
      stats = { branches: Object.keys(refs).length };
      notice = "GitHub branches · Remote only";
    }
  } catch (err) {
    if (!current()) return;
    graphError = String(err);
    notice = "Refresh failed";
  }
  if (current()) {
    loading = false;
    renderProject();
  }
}
function bindBranchKey(swatches) {
  const key = $("branchKey"),
    trigger = $("branchCount"),
    list = $("branchColors");
  const highlight = (ref) => {
    if (!graph || graph.highlight === ref) return;
    graph.highlight = ref;
    graph.schedule();
  };
  function show() {
    if (!list.hidden) return;
    if (!list.childElementCount) {
      const included = new Set(filter);
      const loaded = new Set(rows.map((r) => r.id));
      for (const [ref, color] of swatches) {
        const item = document.createElement("button");
        item.type = "button";
        item.style.setProperty("--branch", color);
        const visible = !included.size || included.has(ref);
        const available = loaded.has(snap.refs[ref]);
        item.textContent = refLabel(ref);
        if (!visible || !available) {
          const note = document.createElement("small");
          note.textContent = !visible ? "Filtered" : "Tip outside view";
          item.append(note);
          item.setAttribute("aria-disabled", "true");
        }
        item.onpointerenter = item.onfocus = () =>
          highlight(visible && available ? ref : null);
        item.onclick = () => {
          if (!visible || !available || !graph) return;
          hide();
          graph.options.selected = selected = snap.refs[ref];
          graph.locate(selected);
          renderSide();
          graph.canvas.focus({ preventScroll: true });
        };
        list.append(item);
      }
    }
    list.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
  }
  function hide() {
    list.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    highlight(null);
  }
  key.onpointerenter = show;
  trigger.onfocus = show;
  trigger.onclick = show;
  key.onpointerleave = () => {
    if (!list.contains(document.activeElement)) hide();
  };
  key.onfocusout = (e) => {
    if (!key.contains(e.relatedTarget)) hide();
  };
  key.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      trigger.focus();
      hide();
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      show();
      const next =
        e.key === "ArrowDown"
          ? e.target.nextElementSibling
          : e.target.previousElementSibling;
      (next && next !== list
        ? next
        : e.key === "ArrowDown"
          ? list.firstElementChild
          : list.lastElementChild
      )?.focus();
    }
  };
}
function renderProject() {
  const planning = screen === "plan",
    title = proj ? label(proj) : plan.title;
  const swatches = branchColors(branchNames());
  header();
  footer();
  graph?.destroy();
  const liveButtons = `${proj?.path ? ib("git", "square-terminal", "Git controls") : ""}${proj?.github ? ib("pulls", "git-pull-request", "Pull requests") : ""}${ib("repoMenu", "ellipsis", "Repository actions (Ctrl + K)")}${proj?.path && db.mode !== "terminal" && snap.remotes?.length ? btn("fetch", "Fetch updates", "refresh-cw") : btn("refresh", "Refresh", "refresh-cw")}`;
  $("main").innerHTML =
    `<div class="project"><div class="projecthead"><div class="between identity"><div class="line grow">${ib("home", "arrow-left", "Back to projects")}<span class="folder">${icon("branch")}</span><div class="grow"><h2 class="truncate">${esc(title)}</h2><div class="truncate mono">${esc(proj ? subtitle(proj) : "Unbound local draft")}</div></div></div><div class="cluster">${planning ? ib("planMenu", "ellipsis", "Plan actions") + btn("save", "Save draft", "", "primary") : liveButtons}</div></div>
 <div class="between modebar"><div class="line">${btn("repo", "Repository view", "activity", planning ? "" : "chosen")}${btn("planning", "Planning mode", "branch", planning ? "chosen" : "")}</div><span class="line status"><i class="dot ${planning ? "amber" : ""}"></i>${planning ? "Draft sandbox" : proj?.path ? "Live repository" : "GitHub repository"}</span></div></div>
 <div class="workspace"><div class="board">
 <div class="tools between"><div class="line grow title">${icon("branch")}${planning ? `<button class="text truncate" data-act="planMenu">${esc(plan.title)} ${icon("chevron-down")}</button><span class="badge draft">Draft</span>` : `Branch graph <div id="branchKey"><button type="button" id="branchCount" class="badge count" aria-expanded="false" aria-controls="branchColors" ${swatches.size ? "" : "disabled"}>${filter.length || swatches.size} of ${swatches.size}<span> branches</span></button><div id="branchColors" role="group" aria-label="Branch colors" hidden></div></div>`}</div>
 <div class="line">${planning ? btn("toggleTimeline", timelineMode ? "Cards" : "Graph", timelineMode ? "list" : "git-merge") + btn("addBranch", "Add branch", "plus", "primary") : btn("dates", periodName(), "clock-3") + btn("filters", "Filter branches", "list-filter")}</div></div>
 <div class="plot ${planning ? "planPlot" : ""}"><div class="ticks ${planning ? "split" : ""}">${planning ? (timelineMode ? "<span>Click line to commit</span><span>Drag point to fork or merge</span>" : "<span>Drag cards to move</span><span>Drag + to connect or create</span>") : ""}</div>
 <div class="stage"><canvas tabindex="0" aria-label="Branch graph. Use arrow keys to move and Enter for details"></canvas><div class="hint" hidden></div></div>
 <div class="caption"><span>${planning ? "Draft only &middot; Shift + A to add a branch" : esc((filter.length ? "Selected branches" : "All branches") + " · " + spanText())}</span>${cursor && !planning ? btn("older", "Load older", "", "text") : ""}<span>${planning ? "Scroll to zoom" : "Older → Newer"}</span></div></div>
 <div class="legend between"><div class="line">${planning ? btn("nextPhase", plan.items.length ? "Start phase " + (lastPhase() + 1) : "Start phase 1", "plus", "outline") : '<span class="key commit">Commit</span><span class="key selected">Selected commit</span><span class="key">Branch path</span>'}</div>
 <div class="line">${(planning ? ib("arrangePlan", "git-fork", "Auto-arrange") + ib("exportPlan", "download", "Export plan") : rows.length ? ib("exportRepo", "download", "Export branch graph as PNG") : "") + ib("list", "list", "Accessible list") + ib("out", "minus", "Zoom out") + btn("reset", "100%", "", "outline", "", "Reset zoom") + ib("in", "plus", "Zoom in") + ib("fit", "maximize", "Fit graph")}</div></div>
 </div><aside class="sidebar stack" id="side"></aside></div></div>`;
  const stage = document.querySelector(".board .stage");
  if (!planning && swatches.size) bindBranchKey(swatches);
  const included = new Set(filter);
  const plotRows =
    !planning && included.size
      ? rows.map((row) => ({
          ...row,
          labels: row.labels.filter(
            (ref) => !isBranch(ref) || included.has(ref),
          ),
        }))
      : rows;
  if (planning)
    graph = timelineMode ? new PhaseTimeline(stage) : new PlanCanvas(stage);
  else if (!plotRows.length) {
    const remote = !proj?.path;
    const msg = loading
      ? "Loading history…"
      : graphError
        ? "Unable to read repository"
        : remote
          ? "Remote branches"
          : snap.head
            ? "No commits in this range"
            : "No commits yet";
    stage.innerHTML = `<div class="graph-empty"><h3>${msg}</h3>${loading ? "" : graphError ? `<span class="code">${esc(graphError)}</span>${btn("refresh", "Retry") + (remote ? btn("attach", "Locate local repository", "folder-open", "primary") : "")}` : remote ? `<span>Locate an existing checkout or clone to explore history.</span>${btn("attach", "Locate local repository", "folder-open", "primary") + btn("list", "Browse branches", "list") + btn("cloneRemote", "Clone repository", "download")}` : snap.head ? btn("all", "Show all history", "history") : btn("planning", "Start planning", "branch")}</div>`;
    graph = null;
  } else
    graph = new BranchCanvas(stage, {
      rows: plotRows,
      refs: snap.refs,
      swatches,
      plan: planning ? plan : null,
      selected: planning ? selectedPlan : selected,
      view: (views[screen] ??= {}),
      select: (n, menu) => guard(() => selectNode(n, menu)),
      focus: (n) => {
        if (n.kind === "plan") selectedPlan = n.id;
        else if (n.kind === "commit") selected = n.id;
        renderSide();
      },
    });
  renderSide();
}
function renderSide() {
  if (!$("side")) return;
  if (screen === "plan") {
    $("side").innerHTML = planCards();
    return;
  }
  const c = rows.find((r) => r.id === selected),
    branch = c?.labels?.map(refLabel).join(", ");
  const note =
    summaryError || hosted.error
      ? "Some metrics unavailable"
      : hosted.merged != null
        ? hosted.merged +
          " pull requests merged " +
          (period === "7" ? "this week" : "in range") +
          "."
        : snap.shallow
          ? "Shallow history · Totals may be incomplete"
          : proj?.github
            ? "Refresh GitHub activity"
            : "Connect GitHub for pull requests";
  $("side").innerHTML =
    `<div class="card stack"><span class="eyebrow">Repository summary</span><h2>${period === "7" ? "This week" : periodName()}</h2><p>Activity across all branches · ${spanText()}</p>
 ${metrics([
   ["Commits", stats.commits],
   [
     proj?.path ? "Active branches" : "Branches",
     stats.active ?? stats.branches,
   ],
   ["Open PRs", hosted.open],
   ["Contributors", stats.contributors],
 ])}${overviewTime()}</div>
 ${
   c
     ? `<div class="card stack"><div class="between"><span class="eyebrow">Selected commit</span>${branch ? `<span class="badge" title="${esc(branch)}">On ${esc(branch)}</span>` : ""}</div>
 <h3>${esc(c.subject || "Untitled commit")}</h3><p id="bodyText">${esc(c.body || "")}</p>
 ${facts([
   ["Commit", c.id.slice(0, 8)],
   ["Author", c.author],
   ["Committed", stamp(c.time)],
 ])}
 <div class="cluster">${btn("details", "View commit details", "arrow-right", "outline", c.id)}${proj?.github ? ib("visitCommit", "external-link", "View on GitHub", c.id) : ""}${ib("context", "ellipsis", "Commit actions", c.id)}</div></div>`
     : `<div class="card stack"><span class="eyebrow">Branches</span><h3>${loading ? "Loading…" : esc(refLabel(snap.branch || "") || "Repository branches")}</h3>${btn("list", "Browse branches", "list")}</div>`
 }
 ${btn("summaryNote", note, summaryError || hosted.error ? "alert-circle" : hosted.merged != null ? "check" : "git-pull-request", "notice")}`;
  if (c && !c.inspected) {
    c.inspected = true;
    call("inspect", { id: c.id })
      .then((v) => {
        c.detail = v;
        c.body = v.message.split("\n").slice(1).join(" ").trim().slice(0, 140);
        if (selected === c.id && $("bodyText"))
          $("bodyText").textContent = c.body;
      })
      .catch(() => (c.inspected = false));
  }
}
function selectNode(n, context) {
  if (n.kind === "base") return toast(n.labels[0]);
  if (n.kind === "plan") {
    selectedPlan = n.id;
    graph.options.selected = n.id;
    graph.paint();
    renderSide();
    if (context) editItem(n.id);
    return;
  }
  selected = n.id;
  if (screen === "repo") {
    graph.options.selected = n.id;
    graph.paint();
    renderSide();
  }
  if (context) commitMenu(n.id);
}
Object.assign(actions, {
  expandDetails: (_, button) => {
    const large = $("panel").classList.toggle("expanded");
    button.innerHTML = icon(large ? "panels-top-left" : "maximize");
    button.title = large ? "Return to side panel" : "Expand to popup";
    button.setAttribute("aria-label", button.title);
  },
  close: closePanel,
  home,
  open: openProject,
  selectProject: (id, el, e) => {
    if (e.detail > 1) return openProject(id);
    pickerId = id;
    renderList();
  },
  clear: () => {
    $("search").value = "";
    filterText = "";
    renderList();
  },
  theme: () => {
    localStorage.theme =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    theme();
    header();
    graph?.paint();
  },
  refresh: () => refresh(),
  older: () => refresh(true),
  all: () => {
    period = "all";
    filter = [];
    views.repo = {};
    return refresh();
  },
  in: () => graph?.zoom(1.25),
  out: () => graph?.zoom(0.8),
  reset: () => graph?.reset(),
  fit: () => graph?.reset(true),
  summaryNote: () =>
    summaryError || hosted.error
      ? modal(
          "Summary unavailable",
          info([summaryError, hosted.error].filter(Boolean).join(" · ")) +
            btn("refreshSummary", "Retry"),
        )
      : proj.github
        ? actions.pulls()
        : actions.manageProject(proj.id),
  refreshSummary: () => {
    closePanel();
    return refresh(false, true);
  },
});
window.addEventListener("DOMContentLoaded", async () => {
  theme();
  try {
    if (detached) {
      document.body.classList.add("detached");
      $("panel").addEventListener("close", () => raw("closeReview"));
      await loadReview(detached);
      return;
    }
    db = await raw("state");
    picker();
    ready = true;
    startUpdates().catch(() => {});
    connected = await raw("authState");
    footer();
  } catch (e) {
    fail(e);
  }
});
