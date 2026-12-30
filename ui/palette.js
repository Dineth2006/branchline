"use strict";
let commandList, lastOutput, backToPalette, buildArgs;
const groupIcons = {
  "Quick actions": "activity",
  Changes: "list",
  Commit: "git-commit-horizontal",
  "Pull & push": "arrow-up-down",
  Branch: "git-branch",
  Remote: "cloud",
  Stash: "history",
  Tags: "branch",
  Repository: "folder",
  "All commands": "command",
};
// A preset builds an argument array. No input passes through a shell.
const recipes = [
  ["Pull & push", "Pull changes", "pull", "", "sync download update"],
  ["Pull & push", "Push changes", "push", "", "upload publish"],
  ["Pull & push", "Fetch updates", "fetch", "remote", "refresh download"],
  ["Pull & push", "Pull with rebase", "pull --rebase"],
  [
    "Pull & push",
    "Publish branch",
    "push --set-upstream",
    "remote branch",
    "track upstream",
  ],
  ["Branch", "Switch branch", "switch", "branch", "checkout change branch"],
  [
    "Branch",
    "Create and switch branch",
    "switch -c",
    "newBranch",
    "new checkout",
  ],
  ["Branch", "Create branch", "branch", "newBranch", "new"],
  [
    "Branch",
    "Merge branch into current",
    "merge --no-edit",
    "source",
    "combine",
  ],
  ["Branch", "Rebase current branch onto…", "rebase", "source"],
  ["Branch", "Rename current branch", "branch -m", "newBranch"],
  ["Branch", "Delete merged local branch", "branch -d", "other", "remove"],
  ["Branch", "Continue rebase", "rebase --continue"],
  ["Branch", "Abort rebase", "rebase --abort", "", "cancel"],
  ["Branch", "Abort merge", "merge --abort", "", "cancel"],
  [
    "Commit",
    "Commit staged changes",
    "commit -m",
    "message",
    "save snapshot co-author",
  ],
  [
    "Commit",
    "Amend last commit",
    "commit --amend --no-edit",
    "",
    "edit previous",
  ],
  ["Commit", "Revert a commit", "revert --no-edit", "revision", "undo"],
  ["Commit", "Cherry-pick commit", "cherry-pick", "revision"],
  ["Changes", "Stage all changes", "add -A", "", "add files"],
  [
    "Changes",
    "Unstage all changes",
    "restore --staged -- .",
    "",
    "reset index",
  ],
  ["Changes", "View unstaged diff", "diff", "", "compare modifications"],
  ["Changes", "View staged diff", "diff --cached", "", "compare index"],
  ["Remote", "List remotes", "remote -v"],
  ["Remote", "Add remote", "remote add", "name url"],
  ["Remote", "Rename remote", "remote rename", "remote name"],
  ["Remote", "Remove remote", "remote remove", "remote", "delete"],
  ["Stash", "Stash changes", "stash push -m", "note", "save shelve"],
  [
    "Stash",
    "Stash including untracked files",
    "stash push -u -m",
    "note",
    "save",
  ],
  ["Stash", "List stashes", "stash list"],
  ["Stash", "Apply latest stash", "stash apply", "", "restore"],
  ["Stash", "Pop latest stash", "stash pop", "", "restore remove"],
  ["Tags", "Create tag", "tag", "tag revision", "new release"],
  ["Tags", "Delete local tag", "tag -d", "existingTag", "remove"],
  ["Tags", "Push tag", "push", "remote tagRef", "publish"],
  ["Tags", "List tags", "tag --list"],
];
function actionSet() {
  const out = [],
    local = !!proj.path,
    gui = local && db.mode !== "terminal";
  function link(group, title, action, description, id = "") {
    out.push({ group, title, description, run: () => actions[action](id) });
  }
  if (local) {
    link(
      "Changes",
      "Working tree & stashes",
      "status",
      "Review changed files and saved work",
    );
    link(
      "Changes",
      "Compare revisions",
      "compare",
      "Inspect commits and file differences",
    );
    link("Repository", "Browse commits", "list", "Open the history list");
    if (db.mode !== "graphical")
      link(
        "Repository",
        term ? "Resume terminal" : "Open terminal",
        "shell",
        "Interactive shell",
      );
  } else {
    link(
      "Repository",
      "Locate local repository",
      "attach",
      "Link an existing checkout",
    );
    link("Repository", "Browse remote branches", "list", proj.github);
  }
  if (proj.github)
    link(
      "Repository",
      "Pull requests",
      "pulls",
      "Review, create and merge on GitHub",
    );
  if (gui)
    for (const [group, title, cmd, fields = "", aliases = ""] of recipes) {
      const recipe = {
        title,
        group,
        cmd,
        fields,
        aliases,
        description: "git " + cmd,
      };
      recipe.run = () => guided(recipe);
      out.push(recipe);
    }
  if (gui)
    link(
      "Repository",
      "Build commit index",
      "index",
      "Accelerate history queries",
    );
  if (db.mode !== "terminal")
    link(
      "Repository",
      "Clone repository",
      "cloneRemote",
      "Copy a repository into an empty folder",
    );
  link(
    "Repository",
    "Refresh repository",
    "refreshSummary",
    "Reload history and activity",
  );
  link(
    "Repository",
    "Manage repository",
    "manageProject",
    "Locate folder or link GitHub",
    proj.id,
  );
  if (local)
    link(
      "Repository",
      "Show Git output",
      "output",
      "Last operation in this session",
    );
  return out;
}
function scoreAction(a, query) {
  const name = a.title.toLowerCase().replace(/[-_]/g, " "),
    cmd = a.description
      .toLowerCase()
      .replace(/^git /, "")
      .replace(/[-_]/g, " ");
  const hay = [name, cmd, a.group.toLowerCase(), a.aliases || ""]
    .join(" ")
    .replace(/[-_]/g, " ");
  const words = query.split(/\s+/);
  if (!words.every((w) => hay.includes(w))) {
    // Abbreviations and incomplete spellings, e.g. "chpck".
    const compact = query.replaceAll(" ", "");
    let j = 0;
    for (const c of name) {
      if (c === compact[j]) j++;
    }
    if (compact.length < 3 || j !== compact.length) return -1;
    return 1;
  }
  return (
    (name === query || cmd === query || a.aliases?.split(" ").includes(query)
      ? 100
      : name.startsWith(query)
        ? 70
        : cmd.startsWith(query)
          ? 60
          : name.includes(query)
            ? 50
            : 30) + (a.raw ? 0 : 5)
  );
}
async function repoMenu(group = "Quick actions", query = "") {
  const gui = proj.path && db.mode !== "terminal",
    items = actionSet();
  const groups = Object.keys(groupIcons).filter(
    (g) =>
      g === "Quick actions" ||
      items.some((i) => i.group === g) ||
      (gui && g === "All commands"),
  );
  if (!groups.includes(group)) group = "Quick actions";
  const id = modal(
    "Repository actions",
    `<div class="line"><label class="search grow">${icon("search")}<input type="search" id="actionSearch" aria-label="Search actions" placeholder="Find an action or Git command…" value="${esc(query)}"></label>${proj.path && db.mode !== "graphical" ? btn("shell", "Terminal", "square-terminal") : ""}</div>
 <div class="palette"><div class="groups">${groups.map((g) => btn("category", g, groupIcons[g], "", g)).join("")}</div>
 <div class="grow"><div class="between"><b id="groupName"></b><small id="matchCount" aria-live="polite"></small></div><div id="matches"></div></div></div>
 <small>↑ ↓ Navigate &nbsp; · &nbsp; Enter Open &nbsp; · &nbsp; Esc Close</small>`,
    "wide",
  );
  const input = $("actionSearch"),
    results = $("matches");
  let matches = [],
    active = 0;
  function mark(index, scroll = true) {
    if (!matches.length) return;
    active = (index + matches.length) % matches.length;
    for (const [i, el] of Array.from(results.children).entries()) {
      el.classList.toggle("highlight", i === active);
      el.setAttribute("aria-current", String(i === active));
    }
    if (scroll) results.children[active].scrollIntoView({ block: "nearest" });
  }
  function render() {
    const q = input.value
      .trim()
      .toLowerCase()
      .replace(/^git\s+/, "")
      .replace(/[-_]/g, " ");
    const catalog = gui
      ? (commandList || []).map((cmd) => ({
          title: cmd,
          group: "All commands",
          description: "git " + cmd,
          raw: true,
          run: () => gitPanel(cmd),
        }))
      : [];
    if (q) {
      matches = (group === "All commands" ? catalog : items.concat(catalog))
        .map((a) => [scoreAction(a, q), a])
        .filter(([n]) => n >= 0)
        .sort((a, b) => b[0] - a[0])
        .map((pair) => pair[1]);
    } else if (group === "Quick actions") {
      const popular = [
        "Working tree & stashes",
        "Pull changes",
        "Push changes",
        "Switch branch",
        "Fetch updates",
        "Commit staged changes",
        "Create and switch branch",
        "Stash changes",
        "Compare revisions",
        "Pull requests",
        "Locate local repository",
        "Browse remote branches",
        "Clone repository",
        "Manage repository",
      ];
      matches = popular
        .map((title) => items.find((i) => i.title === title))
        .filter(Boolean);
    } else
      matches =
        group === "All commands"
          ? catalog
          : items.filter((i) => i.group === group);
    for (const b of document.querySelectorAll(".groups button"))
      b.classList.toggle("chosen", b.dataset.id === group);
    $("groupName").textContent =
      q && group !== "All commands" ? "Search results" : group;
    $("matchCount").textContent = matches.length + " available";
    results.innerHTML =
      matches
        .map((a, i) =>
          listing(
            "pickAction",
            i,
            a.title,
            a.raw ? "Git command · Advanced options" : a.description,
            groupIcons[a.group],
          ),
        )
        .join("") ||
      info(
        gui && !commandList
          ? "Reading Git commands…"
          : "No matches. Try another action or command.",
      );
    results.scrollTop = 0;
    mark(0, false);
  }
  actions.category = (g) => {
    group = g;
    input.value = "";
    render();
    input.focus();
  };
  actions.pickAction = (index) => {
    const chosen = matches[index];
    backToPalette = repoMenu.bind(null, group, input.value);
    return chosen.run();
  };
  input.oninput = render;
  input.onkeydown = (e) => {
    if (!matches.length || e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      mark(active + (e.key === "ArrowDown" ? 1 : -1));
    }
    if (e.key === "Enter") {
      e.preventDefault();
      results.children[active].click();
    }
  };
  render();
  input.focus();
  if (gui && !commandList) {
    commandList = await raw("catalog");
    if (modalId === id) render();
  }
}
function guided(a) {
  const names = branchNames(),
    local = names.filter((n) => n.startsWith("refs/heads/")).map(refLabel);
  const current = refLabel(snap.branch || ""),
    tags = Object.keys(snap.refs || {})
      .filter((n) => n.startsWith("refs/tags/"))
      .map(refLabel);
  const source = names.map(refLabel).filter((n) => n !== current);
  const controls = {
    remote: ["Remote", snap.remotes || [], "origin"],
    branch: ["Local branch", local, current],
    source: ["Source branch", source],
    other: ["Branch to delete", local.filter((n) => n !== current)],
    existingTag: ["Local tag", tags],
    tagRef: ["Tag", tags],
    name: ["Remote name"],
    url: ["Remote URL"],
    revision: ["Commit or ref", null, "HEAD"],
    note: ["Stash message"],
    tag: ["Tag name"],
    newBranch: ["New branch name"],
    message: ["Commit message"],
  };
  const keys = a.fields.split(" ").filter(Boolean);
  const form = keys
    .map((k) => {
      const [label, choices, initial] = controls[k];
      return choices
        ? choose(
            label,
            "param-" + k,
            choices.length ? choices : [["", "No available choices"]],
            initial,
          )
        : field(label, "param-" + k, initial);
    })
    .join("");
  const base = a.cmd.split(" ");
  modal(
    a.title,
    `<div class="between">${btn("backActions", "Actions", "arrow-left", "text")}<code>${esc(current || "Detached HEAD")}</code></div>
 ${form}${keys.includes("message") ? field("Co-author (optional)", "coauthor", "", "Name <email>") : ""}
 <div class="card stack"><span class="eyebrow">Command preview</span><code id="liveCommand"></code></div>
 <div class="cluster actions">${btn("advancedGit", "Advanced options")}${primary("reviewAction", "Review command")}</div>`,
  );
  buildArgs = () => {
    const values = keys.map((k) => val("param-" + k));
    if (values.some((v) => !v || v.startsWith("-")))
      throw Error("Fill in all fields. Values cannot start with a dash.");
    if (keys.includes("tagRef")) values[1] = "refs/tags/" + values[1];
    if (keys.includes("message") && val("coauthor")) {
      if (!/^.+ <[^<> ]+@[^<> ]+>$/.test(val("coauthor")))
        throw Error("Enter the co-author as Name <email>.");
      values[0] += "\n\nCo-authored-by: " + val("coauthor");
    }
    return base.concat(values);
  };
  const update = () => {
    try {
      $("liveCommand").textContent =
        "git " +
        buildArgs()
          .map((v) => (/\s/.test(v) ? JSON.stringify(v) : v))
          .join(" ");
    } catch {
      $("liveCommand").textContent = "git " + a.cmd;
    }
  };
  $("panel").querySelector(".content").oninput = update;
  update();
  actions.advancedGit = () => {
    let preset = base;
    if (keys.every((k) => val("param-" + k))) preset = buildArgs();
    return gitPanel(base[0], preset.slice(1));
  };
}
async function gitPanel(cmd = "", preset = []) {
  if (db.mode === "terminal") return shell();
  if (!cmd) return repoMenu();
  modal(
    "git " + cmd,
    `${btn("backActions", "Repository actions", "arrow-left", "text")}<input type="hidden" id="cmd" value="${esc(cmd)}"><div id="cmdForm" class="stack"></div>`,
    "wide",
  );
  await commandForm(preset);
}
Object.assign(actions, {
  repoMenu: () => repoMenu(),
  backActions: () => (backToPalette ? backToPalette() : repoMenu()),
  reviewAction: () => execute(buildArgs()),
  output: () =>
    modal(
      "Git output",
      lastOutput?.project === proj.id
        ? `<pre>${esc([lastOutput.result.stdout, lastOutput.result.stderr].filter(Boolean).join("\n") || "No output")}</pre>`
        : info("No operation recorded for this project yet."),
      "wide",
    ),
});
document.addEventListener("keydown", (e) => {
  if (screen !== "repo" || $("panel").open || $("ask").open) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    guard(() => repoMenu());
  }
});
