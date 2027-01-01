"use strict";
let term = null,
  deviceTimer,
  terminalTimer,
  commandArgs,
  selectedPR,
  sessionModal;
const primary = (act, name, id = "") => btn(act, name, "", "primary", id);
const visit = (url) => raw("visit", { url });
const commitUrl = (id) => "https://github.com/" + proj.github + "/commit/" + id;
const searchBox = () =>
  `<label class="search">${icon("search")}<input id="find" placeholder="Search…" type="search"></label>`;
function filterList() {
  $("find").oninput = () => {
    for (const el of $("items").children)
      el.hidden = !el.textContent
        .toLowerCase()
        .includes(val("find").toLowerCase());
  };
  $("find").focus();
}
function settings() {
  modal(
    "Workspace settings",
    `${field("Workspace name", "workspace", localStorage.workspace || "My workspace")}
 ${choose(
   "Theme",
   "theme",
   [
     ["light", "Light"],
     ["dark", "Dark"],
   ],
   document.documentElement.dataset.theme,
 )}
 ${choose(
   "Git controls",
   "mode",
   [
     ["hybrid", "Hybrid · graphical actions and terminal"],
     ["graphical", "Graphical · command forms"],
     ["terminal", "Terminal only"],
   ],
   db.mode || "hybrid",
 )}
 ${check("Low-resource mode", "low", db.low)}
 <small>Use smaller history pages, skip untracked scans and rename detection, and defer GitHub refresh for local projects.</small>
 <div class="card stack"><h4>GitHub</h4><p id="auth">${connected ? "Login available" : "Connect your GitHub account to manage private repositories and pull requests."}</p>
 <div class="cluster">${btn("login", connected ? "Sign in again" : "Sign in", "cloud") + (connected ? btn("logout", "Clear login") : "")}</div></div>
 <div class="card stack"><h4>Software updates · ${esc(appVersion || "Branchline")}</h4>
 ${windowsSetup ? ` ${check("Check automatically on startup", "autoUpdates", localStorage.autoUpdates !== "off")}
 <div class="cluster">${btn("checkUpdate", "Check for updates", "refresh-cw")}</div>
 <div id="updateStatus" class="stack">${availableUpdate ? updateNotes() : ""}</div>` : "<small>Update using your package manager or install the latest Linux build.</small>"}</div>
 <div class="actions cluster">${btn("close", "Cancel") + primary("preferences", "Save settings")}</div>`,
  );
}
function addProject() {
  modal(
    "Add repository",
    listing(
      "local",
      "",
      "Add existing repository",
      "Choose a local checkout and detect its GitHub remote",
      "folder-open",
    ) +
      listing(
        "newRepo",
        "clone",
        "Clone repository",
        "Copy a remote repository to an empty folder",
        "download",
      ) +
      listing(
        "newRepo",
        "init",
        "Initialize repository",
        "Start a new local repository",
        "plus",
      ) +
      listing(
        "newRepo",
        "remote",
        "Connect GitHub",
        "Manage branches and pull requests without a clone",
        "cloud",
      ) +
      listing(
        "blank",
        "",
        "Plan a project",
        "Start without a repository",
        "branch",
      ) +
      listing(
        "importPlan",
        "",
        "Import a plan",
        "Open a shared JSON file",
        "upload",
      ),
  );
}
function repoForm(mode, p) {
  const git = mode === "remote",
    manage = mode === "manage",
    clone = mode === "clone";
  const title = {
    local: "Add existing repository",
    attach: "Locate local repository",
    remote: "Connect GitHub",
    init: "Initialize repository",
    clone: "Clone repository",
    manage: "Manage repository",
  }[mode];
  modal(
    title,
    `${clone ? field("Clone URL", "url", p?.github ? "https://github.com/" + p.github + ".git" : "", "HTTPS or SSH") : ""}
 ${git ? "" : `<label>${clone || mode === "init" ? "Empty destination" : "Repository folder"}<div class="line"><input id="folder" value="${esc(clone ? "" : p?.path || "")}" placeholder="Choose a directory">${ib("browse", "folder-open", "Browse folders")}</div></label>`}
 ${field(git || mode === "attach" ? "GitHub repository" : "GitHub repository (optional)", "slug", p?.github, "owner/repository")}
 <small id="detected"></small>
 <p>Open only trusted repositories. Git can run configured hooks, filters and helpers.</p>
 <div class="between">${manage ? btn("forget", "Forget", "trash-2", "danger", p.id) : "<span></span>"}${primary("register", manage ? "Save changes" : title, mode)}</div>`,
  );
  $("panel").dataset.project = p?.id || "";
  if (mode === "attach") $("slug").readOnly = true;
  if (mode === "local" || mode === "attach") {
    $("slug").oninput = () => {
      $("slug").dataset.edited = "yes";
    };
    $("folder").oninput = () => {
      delete $("slug").dataset.edited;
      if (mode === "local") $("slug").value = "";
      $("detected").textContent = "";
    };
    $("folder").onchange = () => guard(detectRemotes);
  }
}
async function detectRemotes() {
  const folder = $("folder"),
    path = val("folder"),
    slug = $("slug");
  if (!path || !folder.onchange) return;
  const names = await raw("localRemotes", { path });
  if (folder !== $("folder") || path !== val("folder")) return;
  if (!slug.readOnly) {
    if (slug.dataset.edited) return;
    slug.value = names[0] || "";
    const list = document.createElement("datalist");
    list.id = "repoRemotes";
    list.innerHTML = options(names);
    $("repoRemotes")?.remove();
    slug.after(list);
    slug.setAttribute("list", list.id);
  }
  $("detected").textContent = names.length
    ? "Detected GitHub remotes · " + names.join(", ")
    : "No GitHub remote detected. Local history is still available.";
}
async function register(mode) {
  if (
    mode === "local" &&
    val("folder") &&
    !$("detected").textContent &&
    !val("slug")
  )
    await detectRemotes();
  const path = val("folder"),
    github = val("slug"),
    url = val("url");
  if (!path && !github)
    throw Error("Choose a folder or enter owner/repository.");
  if ((mode === "local" || mode === "attach") && !path)
    throw Error("Choose an existing repository folder.");
  if (mode === "remote" && !github) throw Error("Enter owner/repository.");
  if (github && !/^[\w.-]+\/[\w.-]+$/.test(github))
    throw Error("Use owner/repository, without the URL.");
  const op = ["clone", "init"].includes(mode) ? mode : "register";
  if (
    op !== "register" &&
    !(await confirmAction(
      op === "clone" ? "Clone repository?" : "Initialize repository?",
      [url, path].filter(Boolean).join("\n"),
    ))
  )
    return;
  const p = await raw(op, {
    path,
    github,
    url,
    confirmed: true,
    attach: mode === "attach",
    locate: ["manage", "attach"].includes(mode)
      ? $("panel").dataset.project
      : null,
  });
  db = await raw("state");
  closePanel();
  filterText = "";
  await openProject(p.id);
}
function dates() {
  const iso = (t) => {
    const d = new Date(t * 1000);
    return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
  };
  modal(
    "History range",
    `${choose(
      "Period",
      "period",
      [
        ["7", "Last 7 days"],
        ["30", "Last 30 days"],
        ["all", "All history"],
        ["custom", "Custom dates"],
      ],
      period,
    )}
 <div id="custom" class="two">${field("From", "from", iso(range().since), "", "date") + field("Through", "through", iso((range().until || Date.now() / 1000) - 1), "", "date")}</div>
 ${primary("setDates", "Apply range")}`,
  );
  $("period").onchange = () =>
    ($("custom").hidden = val("period") !== "custom");
  $("period").onchange();
}
function filters() {
  modal(
    "Filter branches",
    searchBox() +
      `<div class="cluster">${btn("pickAll", "Select all") + btn("pickNone", "Clear")}</div>
 <div id="items" class="stack scroll">${
   branchNames()
     .map(
       (k) =>
         `<label class="check"><input type="checkbox" value="${esc(k)}" ${!filter.length || filter.includes(k) ? "checked" : ""}>${esc(refLabel(k))}</label>`,
     )
     .join("") || info("No branches available.")
 }</div>
 <p>Activity totals include all branches.</p>${primary("setFilters", "Apply filters")}`,
  );
  filterList();
}
function list() {
  const items =
    screen === "plan"
      ? plan.items.map((i) =>
          listing(
            "point",
            i.id,
            i.name,
            baseName(i) + " · " + (i.owner || "Unassigned"),
            "branch",
          ),
        )
      : proj?.path
        ? rows.map((c) =>
            listing(
              "point",
              c.id,
              c.subject,
              c.id.slice(0, 9) + " · " + c.author + " · " + stamp(c.time),
              "git-commit-horizontal",
            ),
          )
        : branchNames()
            .filter((b) => !filter.length || filter.includes(b))
            .map((k) =>
              listing(
                "remoteBranch",
                refLabel(k),
                refLabel(k),
                snap.refs[k],
                "branch",
              ),
            );
  modal(
    screen === "plan"
      ? "Planned branches"
      : proj?.path
        ? "Commit list"
        : "Remote branches",
    searchBox() +
      '<div id="items">' +
      (items.join("") || info("Nothing in this view.")) +
      "</div>",
  );
  filterList();
}
function commitMenu(id) {
  const gui = proj.path && db.mode !== "terminal";
  modal(
    "Commit actions",
    `<code>${esc(id)}</code>${
      listing(
        "details",
        id,
        "Commit details",
        "Inspect changes",
        "git-commit-horizontal",
      ) +
      listing(
        "compare",
        id,
        "Compare revisions",
        "Choose a baseline",
        "arrow-up-down",
      ) +
      (gui
        ? listing("branchAt", id, "New branch here", "", "branch") +
          listing("cherry", id, "Cherry-pick", "", "git-merge") +
          listing("revert", id, "Revert", "", "rotate-ccw")
        : "") +
      (proj.github
        ? listing("visitCommit", id, "View on GitHub", "", "external-link")
        : "")
    }`,
  );
}
let comparison = null,
  diffFile,
  sideBySide = true;
async function details(id, seed = null) {
  const token = modal("Commit details", info("Loading commit…"), "drawer");
  const r =
    rows.find((c) => c.id === id)?.detail || (await call("inspect", { id }));
  if (token !== modalId) return;
  const [title, ...body] = r.message.split("\n");
  const view = modal(
    "Commit details",
    `<div class="between"><h2>${esc(title)}</h2>${detached ? "" : ib("context", "ellipsis", "Commit actions", r.id)}</div>
 ${body.length ? `<p class="code">${esc(body.join("\n").trim())}</p>` : ""}
 <div class="line"><code class="grow">${esc(r.id)}</code>${ib("copy", "copy", "Copy commit ID", r.id)}</div>
 ${facts([
   ["Author", r.author[0] + " <" + r.author[1] + ">"],
   ["Authored", r.author[2]],
   ["Committer", r.committer[0] + " <" + r.committer[1] + ">"],
   ["Committed", r.committer[2]],
   ["References", r.refs || "—"],
 ])}
 <div class="cluster">${r.parents.map((p, n) => btn("details", "Parent " + (n + 1) + " · " + p.slice(0, 8), "git-commit-horizontal", "outline", p)).join("")}${proj.github ? btn("visitCommit", "View on GitHub", "external-link", "outline", r.id) : ""}</div>
 <h3>Changes</h3>${comparisonFields(r.id, r.parents)}`,
    "drawer",
  );
  $("files").dataset.commit = r.id;
  if (seed) restoreFields(seed);
  await compare(seed?.file);
  if (detached && view === modalId)
    await raw("reviewTitle", {
      title: detached.name + " · " + r.id.slice(0, 8) + " · " + title,
    });
}
function restoreFields(seed) {
  $("base").value = seed.base;
  $("target").value = seed.target;
  $("mergeBase").checked = seed.mergeBase;
}
async function loadReview(seed) {
  proj = { id: seed.project, github: seed.github };
  sideBySide = seed.sideBySide;
  if (seed.commit) await details(seed.commit, seed);
  else {
    modal("Compare revisions", comparisonFields(), "drawer");
    restoreFields(seed);
    await compare(seed.file);
    await raw("reviewTitle", { title: seed.name + " · " + seed.target });
  }
  if (!$("files")?.querySelector(".scroll")) return;
  $("panel").scrollTop = seed.scroll;
  $("patch").scrollTop = seed.patchScroll;
  $("patch").scrollLeft = seed.patchLeft;
  $("files").querySelector(".scroll").scrollTop = seed.filesScroll;
}
actions.openReview = async () => {
  const current = modalId;
  await call("openReview", {
    name: label(proj),
    github: proj.github,
    commit: $("files").dataset.commit,
    base: val("base"),
    target: val("target"),
    mergeBase: $("mergeBase").checked,
    sideBySide,
    file: $("diffTools").firstChild ? diffFile?.path : null,
    scroll: $("panel").scrollTop,
    patchScroll: $("patch").scrollTop,
    patchLeft: $("patch").scrollLeft,
    filesScroll: $("files").querySelector(".scroll")?.scrollTop || 0,
  });
  if (current === modalId) closePanel();
};
function comparisonFields(id = "", parents = []) {
  return `<div class="line"><label>Base<input list="parents" id="base" value="${esc(parents[0])}" placeholder="First parent"><datalist id="parents">${parents.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist></label>${ib("swap", "arrow-up-down", "Swap revisions")}${field("Target", "target", id || "HEAD")}</div>
 <div class="between">${check("Compare from merge base", "mergeBase") + primary("runCompare", "Compare")}</div><div id="files"></div><div id="diffTools"></div><div id="patch"></div>`;
}
async function compare(preferredFile) {
  const token = modalId;
  $("files").textContent = "Comparing…";
  $("patch").replaceChildren();
  $("diffTools").replaceChildren();
  $("issue").hidden = true;
  const r = await call("compare", {
    target: val("target") || "HEAD",
    base: val("base"),
    mergeBase: $("mergeBase").checked,
  }).catch((e) => {
    if (token === modalId) $("files").textContent = "Comparison unavailable.";
    throw e;
  });
  if (token !== modalId) return;
  comparison = r;
  $("files").innerHTML =
    `<div class="between"><h4>${r.files.length} changed files</h4><code>${r.base.slice(0, 9)} → ${r.target.slice(0, 9)}</code></div>
 <div class="scroll">${r.files.map((f, i) => listing("file", i, (f.from ? f.from + " → " : "") + f.path, f.status + " · " + (f.binary ? "Binary" : f.submodule ? "Submodule" : "+" + f.added + "  −" + f.deleted), "file-text")).join("") || info("No changes between these revisions.")}</div>`;
  if (r.files.length)
    await showFile(
      Math.max(
        0,
        r.files.findIndex((f) => f.path === preferredFile),
      ),
    );
}
async function showFile(i) {
  const c = comparison,
    f = c.files[i];
  diffFile = f;
  $("diffTools").innerHTML =
    `<div class="between"><code>${esc(f.path)}</code>${btn("split", sideBySide ? "Unified" : "Side by side", "unfold-horizontal")}</div>`;
  $("patch").textContent = "Reading patch…";
  if (f.binary) {
    $("patch").textContent = "Binary content changed.";
    return;
  }
  const patch = await call("compare", {
    base: val("base") ? c.base : "",
    target: c.target,
    file: f.path,
    from: f.from,
  });
  if (diffFile !== f || !$("patch")) return;
  f.patch = patch;
  drawDiff();
}
function drawDiff() {
  const patch = diffFile?.patch;
  if (!patch) return;
  let a = 0,
    b = 0,
    left = [],
    right = [],
    html = "",
    inside = false;
  const row = (n, m, x, y, style = "") =>
    `<div class="diff ${sideBySide ? "side" : ""}"><span class="ln">${n}</span>${sideBySide ? `<span class="${style && n ? "del" : ""}">${esc(x)}</span>` : ""}<span class="ln">${m}</span><span class="${sideBySide ? (style && m ? "add" : "") : style}">${esc(y)}</span></div>`;
  function flush() {
    for (let j = 0; j < Math.max(left.length, right.length); j++)
      html += row(
        left[j]?.[0] || "",
        right[j]?.[0] || "",
        left[j]?.[1],
        right[j]?.[1],
        "change",
      );
    left = [];
    right = [];
  }
  const lines = patch.patch.split("\n");
  for (const line of lines.slice(0, 5000)) {
    const match = line.match(/^@@ -(\d+).*? \+(\d+)/);
    if (match) {
      a = +match[1];
      b = +match[2];
      inside = true;
    }
    if (inside && line.startsWith("-")) {
      if (sideBySide) left.push([a++, line.slice(1)]);
      else html += row(a++, "", "", line, "del");
    } else if (inside && line.startsWith("+")) {
      if (sideBySide) right.push([b++, line.slice(1)]);
      else html += row("", b++, "", line, "add");
    } else {
      flush();
      if (inside && line.startsWith(" "))
        html += row(a++, b++, line.slice(1), line.slice(1));
      else if (line)
        html += `<div class="diff"><span class="chunk">${esc(line)}</span></div>`;
    }
  }
  flush();
  $("patch").innerHTML =
    html +
    (patch.truncated || lines.length > 5000
      ? info("Large patch · preview truncated")
      : "");
}

async function changes() {
  const token = modal(
    "Working tree & stashes",
    info("Reading changes…"),
    "wide",
  );
  const r = await call("status");
  if (token !== modalId) return;
  const buttons =
    db.mode !== "terminal"
      ? ["add", "restore", "commit", "stash", "merge", "rebase"]
      : [];
  modal(
    "Working tree & stashes",
    `<div class="cluster">${buttons.map((c) => btn("git", c, "", "outline", c)).join("")}</div>
 <h4>${r.changes.length} changes</h4>${r.untrackedDeferred ? info("Untracked scan deferred in low-resource mode.") : ""}
 <div class="scroll">${r.changes.map((c) => `<div class="item"><code>${esc(c.xy)}</code> ${esc(c.path)}</div>`).join("") || info("No changes detected.")}</div><h4>Stashes</h4>
 ${r.stashes.map((s) => listing("stash", s.split("\t")[0], s.split("\t")[0], s.split("\t")[2], "history")).join("") || info("No stashes.")}
 ${snap.operations?.length ? info("In progress · " + snap.operations.join(", ")) : ""}`,
    "wide",
  );
}
async function commandForm(preset) {
  const cmd = val("cmd"),
    ref = $("cmdForm");
  ref.innerHTML = cmd ? info("Loading…") : info("No matching commands.");
  if (!cmd) return;
  const r = await raw("usage", { command: cmd });
  if (val("cmd") !== cmd || $("cmdForm") !== ref) return;
  const presets = preset.slice();
  const sub = r.subcommands?.includes(presets[0]) ? presets.shift() : "";
  ref.innerHTML = `${r.guide ? info(r.guide) : ""}${r.subcommands?.length ? choose("Action", "sub", [["", "Default"], ...r.subcommands], sub) : ""}
 ${r.options.length ? `<details><summary>Options · ${r.options.length}</summary><div class="scroll" id="cmd-options">${r.options.map((o) => `<label class="check"><input type="checkbox" value="${esc(o.flag)}">${esc(o.label)}</label>`).join("")}</div></details>` : ""}
 <div id="arguments" class="stack"></div><div>${btn("arg", "Add argument", "plus")}</div>
 ${r.help ? `<details><summary>Command help</summary><pre>${esc(r.help)}</pre></details>` : ""}
 <div class="cluster actions">${btn("interactive", "Run interactively", "square-terminal")}${primary("execute", "Review command")}</div>`;
  for (let j = 0; j < Math.max(1, r.fields?.length || 0, presets.length); j++)
    addArg(r.fields?.[j], presets[j]);
}
function addArg(name, text) {
  const holder = $("arguments"),
    idx = holder.children.length;
  holder.insertAdjacentHTML(
    "beforeend",
    field(
      name || "Argument " + (idx + 1),
      "arg" + idx,
      text,
      "One value per field, no quotes",
    ),
  );
}
function args() {
  return [
    val("cmd"),
    val("sub"),
    ...Array.from(
      document.querySelectorAll("#cmd-options input:checked"),
      (n) => n.value,
    ),
    ...Array.from($("arguments").querySelectorAll("input"), (n) => n.value),
  ].filter(Boolean);
}
async function execute(a = args()) {
  const preview = await call("prepare", { args: a });
  const text = [
    preview.directory,
    "git " + a.map((x) => JSON.stringify(x)).join(" "),
    preview.warning,
    preview.affected,
    ...(preview.localChanges || []).map((x) => x.xy + " " + x.path),
    preview.stashes,
  ]
    .filter(Boolean)
    .join("\n");
  if (!(await confirmAction("Run Git command?", text, "Run Git"))) return;
  await runJob("execute", { args: a, preview });
}
async function runJob(op, q = {}) {
  const request = crypto.randomUUID();
  modal(
    "Git operation",
    info("Waiting for Git…") +
      btn("cancel", "Cancel job", "", "outline", request),
  );
  const r = await call(op, { ...q, confirmed: true, request });
  const result = r.result || r;
  lastOutput = { project: proj.id, result };
  modal(
    result.ok ? "Git completed" : "Git needs attention",
    `<pre>${esc([result.stdout, result.stderr, result.truncated ? "Output truncated" : ""].filter(Boolean).join("\n") || "Completed successfully.")}</pre>
 <div class="cluster">${btn("status", "Check working tree", "list")}${primary("close", "Done")}</div>`,
    "wide",
  );
  await refresh();
}
async function stopTerm() {
  clearTimeout(terminalTimer);
  term?.dispose();
  term = null;
  await raw("terminalClose");
}
async function loadTerminal() {
  if (typeof Terminal === "function") return;
  await new Promise((ok, fail) => {
    const script = document.createElement("script");
    script.src = "xterm.js";
    script.onload = ok;
    script.onerror = () => fail(Error("Terminal failed to load"));
    document.head.append(script);
  });
}
async function shell(a) {
  if (!term) {
    const text = a
      ? "git " + a.map((x) => JSON.stringify(x)).join(" ")
      : "Interactive shell";
    if (
      !(await confirmAction(
        "Start terminal?",
        text +
          "\n" +
          proj.path +
          "\nNative commands run with your user privileges.",
        "Start",
      ))
    )
      return;
    await loadTerminal();
    const cols = Math.floor((Math.min(780, innerWidth * 0.94) - 96) / 8);
    await call("terminal", { confirmed: true, args: a, rows: 22, cols });
    const t = (term = new Terminal({
      cols,
      rows: 22,
      fontSize: 13,
      scrollback: 1400,
      theme: {
        background: "#0e1622",
        foreground: "#ebeff9",
        cursor: "#ff8966",
      },
    }));
    const host = document.createElement("div");
    host.id = "terminal";
    t.host = host;
    let input = "";
    t.onData((s) => (input += s));
    async function pump() {
      if (term !== t) return;
      try {
        const send = input.slice(0, 8192);
        input = input.slice(send.length);
        const r = await raw("terminalIo", { input: send });
        if (t !== term) return;
        if (r.bytes.length) t.write(Uint8Array.from(r.bytes));
        if (r.exit != null && !r.bytes.length) {
          t.writeln("\r\nProcess exited · " + r.exit);
          return;
        }
        terminalTimer = setTimeout(
          pump,
          document.hidden || !t.host.isConnected
            ? 300
            : r.bytes.length
              ? 12
              : 65,
        );
      } catch (e) {
        if (t === term) fail(e);
      }
    }
    t.run = pump;
  } else if (a) throw Error("End the existing terminal session first.");
  modal(
    "Terminal",
    `<div id="shellHost"></div><div class="between">${info("Closing this panel keeps the session running.")}${btn("stop", "End session", "x")}</div>`,
    "wide",
  );
  $("shellHost").append(term.host);
  if (!term.element) {
    term.open(term.host);
    term.run();
  }
  term.focus();
}
async function pulls() {
  const request = ++overviewSeq;
  const token = modal(
    "Pull requests",
    info("Loading GitHub activity…"),
    "drawer",
  );
  const r = await call("overview", range()).catch((error) => {
    if (request === overviewSeq && token === modalId) {
      hosted = { error: String(error) };
      renderSide();
    }
    throw error;
  });
  if (token !== modalId || request !== overviewSeq) return;
  hosted = r.stale ? { ...r.stale, error: r.error } : r;
  renderSide();
  modal(
    "Pull requests",
    `<div class="between"><h3>${esc(proj.github)}</h3>${primary("newPR", "Create PR")}</div>
 ${overviewTime()}${r.error ? info("Cached · " + r.error) : ""}
 ${metrics([
   ["Open PRs", hosted.open],
   ["Merged in range", hosted.merged],
 ])}
 ${searchBox()}<div id="items">${hosted.pulls.map((p) => listing("pull", p.number, "#" + p.number + "  " + p.title, p.author + " · " + p.head + " → " + p.base + (p.draft ? " · Draft" : ""), "git-pull-request")).join("") || info("No open pull requests.")}</div>`,
    "drawer",
  );
  filterList();
}
function newPR(head) {
  modal(
    "Create pull request",
    `<code>${esc(proj.github)}</code><div class="two">${field("Head branch", "head", head, "owner:branch") + field("Base branch", "base", hosted.default || "main")}</div>
 ${field("Title", "title")}<label>Description<textarea id="prBody"></textarea></label>${check("Open as draft", "draft")}
 ${primary("openPR", "Review and create")}`,
  );
}
async function pull(number) {
  const token = modal(
    "Pull request",
    info("Inspecting pull request…"),
    "drawer",
  );
  const p = await call("pull", { number: Number(number) });
  if (token !== modalId) return;
  selectedPR = p;
  const methods = ["merge", "squash", "rebase"].filter(
    (k) => hosted.methods?.[k] !== false,
  );
  const allowed =
    methods.length &&
    !p.draft &&
    p.state === "open" &&
    p.mergeable &&
    ["clean", "has_hooks"].includes(p.mergeState);
  modal(
    "Pull request #" + number,
    `<h2>${esc(p.title)}</h2>${facts([
      ["Repository", proj.github],
      ["Author", p.author],
      ["Head", p.source + " / " + p.head],
      ["Commit", p.sha],
      ["Base", p.base],
      ["State", p.draft ? "Draft" : p.mergeState || "Pending"],
    ])}
 <h4>Reviews</h4>${Array.isArray(p.reviews) ? p.reviews.map((r) => info(r[0] + " · " + r[1])).join("") || info("No reviews") : info("Reviews unavailable")}
 <h4>Checks</h4>${p.checks.firstPage?.map((c) => info(c[0] + " · " + (c[2] || c[1]))).join("") || info(p.checks.unavailable || "No check runs")}
 ${allowed ? choose("Merge method", "method", methods) + primary("mergePR", "Review merge") : info("Direct merge unavailable. Check reviews, conflicts, required checks and repository rules.")}
 <div class="cluster">${btn("pull", "Refresh", "refresh-cw", "outline", number) + btn("visit", "View on GitHub", "external-link", "outline", p.url)}</div>`,
    "drawer",
  );
}
async function login() {
  clearTimeout(deviceTimer);
  const configured = await raw("deviceConfigured");
  modal(
    "Sign in to GitHub",
    `
  <p>Connect private repositories, publish planned branches and manage pull requests. Local Git works without signing in.</p>
  ${configured ? "<p>Authorize Branchline in your browser using a one-time code.</p>" + primary("deviceLogin", "Continue with GitHub") : info("Browser sign-in needs a registered GitHub App. This build can open GitHub with token permissions already selected.")}
  <details ${configured ? "" : "open"}><summary>Advanced authentication</summary><div class="stack">
  <h4>Personal access token</h4>
  <p>Choose a permission preset, select your repositories on GitHub, then generate and paste the token.</p>
  <div class="cluster">${btn("visit", "Read only", "external-link", "outline", "https://github.com/settings/personal-access-tokens/new?name=Branchline&contents=read&pull_requests=read")}
  ${btn("visit", "Manage branches and PRs", "external-link", "outline", "https://github.com/settings/personal-access-tokens/new?name=Branchline&contents=write&pull_requests=write")}</div>
  <label>GitHub token<input type="password" id="githubToken" autocomplete="off" spellcheck="false" placeholder="Paste token here"></label>
  <small>Branchline verifies your account with GitHub before saving the token in your system credential store.</small>
  ${primary("tokenLogin", "Connect account")}
  </div></details>
  ${configured ? "" : '<details><summary>Use your own GitHub App</summary><div class="stack"><p>For device sign-in, use a registered app with device flow enabled.</p>' + field("Public client ID", "clientId", "", "Client ID, never a secret") + btn("deviceLogin", "Continue with GitHub", "cloud") + "</div></details>"}`,
  );
  const input = $("githubToken");
  $("panel").addEventListener("close", () => (input.value = ""), {
    once: true,
  });
  input.onkeydown = (e) => {
    if (e.key === "Enter")
      $("panel").querySelector('[data-act="tokenLogin"]').click();
  };
}
async function signedIn(result) {
  connected = true;
  hosted = {};
  closePanel();
  footer();
  toast("Connected to GitHub as @" + result.login);
  if (proj?.github) await refresh();
}
async function tokenLogin() {
  const token = val("githubToken");
  if (!token) throw Error("Enter a GitHub token first.");
  $("githubToken").value = "";
  const result = await raw("tokenLogin", { token });
  await signedIn(result);
}
async function deviceLogin() {
  const start = modalId;
  const clientId = val("clientId");
  if ($("clientId") && !clientId)
    throw Error("Enter your app’s public client ID.");
  const d = await raw("device", { clientId });
  if (start !== modalId || !$("panel").open) return;
  if (!d.device_code) throw Error(d.error || "Sign-in unavailable");
  modal(
    "Sign in to GitHub",
    `<p>Enter this one-time code at github.com/login/device. Check the app name before authorizing.</p><div class="between"><h2>${esc(d.user_code)}</h2>${btn("copy", "Copy code", "copy", "outline", d.user_code)}</div><small>Waiting for authorization...</small>${btn("visit", "Reopen GitHub", "external-link", "primary", "https://github.com/login/device")}${btn("stopLogin", "Cancel")}`,
  );
  const id = modalId,
    deadline = Date.now() + d.expires_in * 1000;
  let interval = 1000 * (d.interval || 5);
  async function checkDevice() {
    if (id !== modalId || !$("panel").open) return;
    if (Date.now() > deadline) throw Error("Device code expired");
    const r = await raw("device", { code: d.device_code, clientId });
    if (id !== modalId || !$("panel").open) return;
    if (r.connected) {
      await signedIn(r);
      return;
    }
    if (r.error === "slow_down") interval += 5000;
    else if (r.error !== "authorization_pending") throw Error(r.error);
    deviceTimer = setTimeout(() => guard(checkDevice), interval);
  }
  deviceTimer = setTimeout(() => guard(checkDevice), interval);
  await visit("https://github.com/login/device");
}

Object.assign(actions, {
  settings,
  help: () =>
    modal(
      "Using Branchline",
      `<h4>Explore</h4><p>Open a project with the arrow or Enter. Drag to pan, use Ctrl + wheel to zoom and select a point to update the sidebar. Choose View commit details for comparisons. Right-click for actions.</p>
 ${facts([
   ["Move between points", "Arrow keys"],
   ["Inspect", "Enter"],
   ["Zoom", "− / +"],
   ["Reset zoom", "0"],
   ["Repository actions", "Ctrl + K"],
   ["Save plan", "Ctrl + S"],
   ["Close panel", "Escape"],
 ])}
 <h4>Plan</h4><p>Drag cards to arrange them. Drag + to empty space to add a branch or planned commit, or onto another planned branch to change its base. Use the plan title to auto-arrange, share drafts or review branch creation. Saving a draft only updates local data.</p>
 <h4>GitHub</h4><p>Use workspace settings to connect with a fine-grained token or a GitHub app. Link an owner/repository in Manage repository.</p>
 ${btn("settings", "Workspace settings", "settings")}`,
    ),
  preferences: async () => {
    db = await raw("settings", { mode: val("mode"), low: $("low").checked });
    localStorage.theme = val("theme");
    localStorage.workspace = val("workspace").slice(0, 32);
    if ($("autoUpdates")) localStorage.autoUpdates = $("autoUpdates").checked ? "on" : "off";
    closePanel();
    theme();
    header();
    footer();
    if (screen !== "picker") renderProject();
  },
  addProject,
  local: async () => {
    repoForm("local");
    await actions.browse();
  },
  attach: async () => {
    repoForm("attach", proj);
    await actions.browse();
  },
  newRepo: (mode) => repoForm(mode),
  cloneRemote: () => repoForm("clone", proj),
  manageProject: (id) =>
    repoForm(
      "manage",
      db.projects.find((p) => p.id === id),
    ),
  register,
  browse: async () => {
    const input = $("folder"),
      folder = await raw("chooseFolder");
    if (folder && input === $("folder")) {
      input.value = folder;
      input.oninput?.();
      await detectRemotes();
    }
  },
  forget: (id) => {
    const p = db.projects.find((p) => p.id === id);
    modal(
      "Remove repository?",
      `
      <h3>${esc(label(p))}</h3>
      <code>${esc(p.path || p.github)}</code>
      <p>This removes the project from Branchline. Your saved plans will remain available. Nothing on GitHub will change.</p>
      ${
        p.path
          ? choose(
              "Local files",
              "removalMode",
              [
                ["keep", "Keep files on this computer"],
                ["recycle", "Move entire repository to the system trash"],
              ],
              "keep",
            )
          : ""
      }
      <p class="error" id="recycleWarning" hidden>This includes uncommitted changes, untracked files and local commits you haven’t pushed.</p>
      <div class="cluster actions">${btn("close", "Cancel")}${btn("confirmRemoval", "Remove from Branchline", "trash-2", "outline danger", id)}</div>`,
    );
    if (p.path)
      $("removalMode").onchange = () => {
        $("recycleWarning").hidden = val("removalMode") !== "recycle";
      };
  },
  confirmRemoval: async (id) => {
    const p = db.projects.find((p) => p.id === id);
    const recycle = val("removalMode") === "recycle";
    if (
      recycle &&
      !(await confirmAction(
        "Move the entire folder to the system trash?",
        p.path +
          "\n\nAll files and local Git history in this folder will be moved.",
        "Move to trash",
      ))
    )
      return;
    db = await raw("forget", {
      project: id,
      confirmed: true,
      recycle,
      expectedPath: p.path,
    });
    cache.delete(id);
    closePanel();
    picker();
    toast(
      recycle
        ? "Repository moved to the system trash"
        : "Removed from Branchline. Local files kept.",
    );
  },
  dates,
  filters,
  pickAll: () =>
    document
      .querySelectorAll("#items input")
      .forEach((n) => (n.checked = true)),
  pickNone: () =>
    document
      .querySelectorAll("#items input")
      .forEach((n) => (n.checked = false)),
  setFilters: () => {
    const picked = Array.from(
      document.querySelectorAll("#items input:checked"),
      (n) => n.value,
    );
    if (!picked.length) throw Error("Select at least one branch.");
    filter = picked.length === branchNames().length ? [] : picked;
    views.repo = {};
    closePanel();
    return refresh();
  },
  setDates: () => {
    if (val("period") === "custom") {
      const start = new Date(val("from") + "T00:00:00"),
        end = new Date(val("through") + "T00:00:00");
      end.setDate(end.getDate() + 1);
      if (!(end > start)) throw Error("Choose a valid date range.");
      custom = { since: start.getTime() / 1000, until: end.getTime() / 1000 };
    }
    period = val("period");
    views.repo = {};
    closePanel();
    return refresh();
  },
  list,
  point: (id) => {
    const n = graph?.layout.nodes.find((n) => n.id === id);
    if (n) {
      closePanel();
      graph.locate(n.id);
      return selectNode(n, false);
    }
  },
  context: commitMenu,
  details: (id) => details(id),
  compare: (id) => {
    modal("Compare revisions", comparisonFields(id), "drawer");
    return compare();
  },
  runCompare: compare,
  swap: () => {
    const a = val("base");
    if (!a) throw Error("Choose a base first.");
    $("base").value = val("target");
    $("target").value = a;
    return compare();
  },
  file: showFile,
  split: () => {
    sideBySide = !sideBySide;
    if (diffFile.patch) {
      drawDiff();
      document.querySelector('[data-act="split"]').textContent = sideBySide
        ? "Unified"
        : "Side by side";
    }
  },
  copy: async (text) => {
    await navigator.clipboard.writeText(text);
    $("panel").querySelector('[data-act="copy"]').innerHTML = icon("check");
  },
  visit,
  visitCommit: (id) => visit(commitUrl(id)),
  git: (cmd) => gitPanel(cmd),
  arg: () => addArg(),
  execute: () => execute(),
  interactive: () => shell(args()),
  shell: () => shell(),
  stop: async () => {
    await stopTerm();
    closePanel();
    await refresh();
  },
  status: changes,
  stash: (id) =>
    db.mode === "terminal" ? shell() : gitPanel("stash", ["show", id]),
  cherry: (id) => gitPanel("cherry-pick", [id]),
  revert: (id) => gitPanel("revert", ["--no-edit", id]),
  branchAt: (id) => gitPanel("branch", ["", id]),
  cancel: (request) => raw("cancel", { request }),
  index: async () => {
    if (
      await confirmAction(
        "Build commit index?",
        "Write a commit graph in this repository to accelerate history queries.",
        "Build index",
      )
    )
      await runJob("index");
  },
  fetch: () =>
    modal(
      "Fetch updates",
      choose("Remote", "remote", snap.remotes, "origin") +
        info(
          "Update remote tracking refs. Your working branch will stay unchanged.",
        ) +
        primary("runFetch", "Fetch updates"),
    ),
  runFetch: () => runJob("fetch", { remote: val("remote") }),
  login,
  tokenLogin,
  deviceLogin,
  logout: async () => {
    await raw("disconnect");
    overviewSeq++;
    connected = await raw("authState");
    hosted = {};
    closePanel();
    footer();
    renderSide();
  },
  stopLogin: () => {
    clearTimeout(deviceTimer);
    closePanel();
  },
  pulls,
  pull,
  newPR,
  remoteBranch: newPR,
  openPR: async () => {
    const q = {
      head: val("head"),
      base: val("base"),
      title: val("title"),
      body: val("prBody"),
      draft: $("draft").checked,
    };
    if (
      !(await confirmAction(
        "Create pull request in " + proj.github + "?",
        q.title + "\n" + q.head + " → " + q.base,
        "Create PR",
      ))
    )
      return;
    const r = await call("openPr", { ...q, confirmed: true });
    if (r.error)
      throw Error(r.error + " · Check open pull requests before retrying.");
    await pull(r.number);
    await refresh();
  },
  mergePR: async () => {
    const { sha, number, base } = selectedPR,
      method = val("method");
    if (
      !(await confirmAction(
        "Merge PR #" + number + "?",
        proj.github + " · " + method + "\n" + sha + " → " + base,
        "Merge",
      ))
    )
      return;
    const r = await call("mergePr", { number, sha, method, confirmed: true });
    if (!r.merged)
      throw Error(r.error || "Merge not confirmed. Refresh to verify.");
    closePanel();
    toast("Pull request merged");
    await refresh();
  },
});
document.addEventListener("keydown", (e) => {
  if ($("panel").open || $("ask").open) return;
  if (
    screen === "plan" &&
    e.shiftKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.metaKey &&
    e.key.toLowerCase() === "a"
  ) {
    e.preventDefault();
    editItem();
  }
  if ((e.metaKey || e.ctrlKey) && e.key === "s" && screen === "plan") {
    e.preventDefault();
    guard(savePlan);
  }
});
