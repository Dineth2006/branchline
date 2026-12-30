(async () => {
  if (
    !window.__TAURI__ ||
    !document.querySelector(".repo") ||
    window.smokeStarted
  )
    return;
  window.smokeStarted = true;
  const send = (op, q = {}) =>
    window.__TAURI__.core.invoke("request", { op, q });
  let step = "init";
  try {
    const check = (state, name) => {
      if (!state) throw Error(name);
    };
    const el = (act) => document.querySelector('[data-act="' + act + '"]');
    const wait = async (name, fn) => {
      step = name;
      for (let i = 0; i < 180; i++) {
        if (await fn()) return;
        await new Promise((r) => setTimeout(r, 40));
      }
      throw Error(
        "Timed out " +
          (document.getElementById("issue")?.textContent ||
            document.getElementById("toast")?.textContent ||
            ""),
      );
    };
    const click = (id) => {
      step = id;
      el(id).click();
    };
    const set = (id, value) => (document.getElementById(id).value = value);
    await window.loadTerminal();
    check(typeof Terminal === "function", "xterm");
    const d = await send("state");
    const project = d.projects[0].id;
    click("open");
    await wait(
      "commit point",
      () => !!document.querySelector(".board canvas") && !!el("details"),
    );
    check(
      document.querySelector("#side h3").textContent === "hello",
      "wrong commit",
    );
    click("in");
    check(el("reset").textContent === "125%", "zoom failed");
    click("fit");
    check(!document.querySelector("#panel").open, "unexpected drawer");
    for (let count = 1; count <= 2; count++) {
      click("details");
      await wait("drawer", () => document.querySelector("#files h4"));
      click("openReview");
      await wait(
        "drawer released",
        () => !document.querySelector("#panel").open,
      );
      await wait(
        "review window " + count,
        async () => (await send("smoke_reviews")) === count,
      );
    }
    click("exportRepo");
    await wait(
      "repository PNG",
      () => document.getElementById("toast").textContent === "PNG saved",
    );
    click("planning");
    click("toggleTimeline");
    click("addBranch");
    set("itemName", "task/client");
    set("mergeTarget", document.getElementById("itemBase").value);
    set("owner", "Test person");
    click("commitItem");
    await wait("item", () => el("editBranch"));
    document.querySelector('[data-node^="item:"] .addStep').click();
    set("commitTitle", "Homepage");
    click("saveMilestone");
    document.querySelector(".commitStep input").click();
    click("toggleTimeline");
    check(document.querySelector(".phasePoint.merge"), "planned PR missing");
    click("nextPhase");
    set("itemName", "task/payments");
    set("mergeTarget", document.getElementById("itemBase").value);
    click("commitItem");
    await wait(
      "phase 2",
      () => document.querySelectorAll(".phaseBar").length === 2,
    );
    click("arrangePlan");
    for (const id of ["planBrief", "planTemplate", "planImage"]) {
      click("exportPlan");
      click(id);
      await wait(id, () => !document.getElementById("panel").open);
    }
    click("save");
    await wait("save", () =>
      document.querySelector("#foot").textContent.includes("saved locally"),
    );
    const p = Object.values((await send("state")).plans)[0];
    check(
      p.items[1].phase === 2 && p.items[1].mergeTarget === p.items[0].base,
      "phase persistence",
    );
    document.querySelector(".phasePoint.branch:nth-of-type(2)").click();
    click("close");
    const milestone = p.canvas["item:" + p.items[0].id].commits[0];
    check(
      milestone.done && milestone.title === "Homepage",
      "planned commit persistence",
    );
    check(
      p.items[0].owner === "Test person" && p.project === project,
      "draft persistence",
    );
    check(
      !Object.hasOwn(
        (await send("snapshot", { project })).refs,
        "refs/heads/task/client",
      ),
      "draft wrote Git",
    );
    click("planMenu");
    click("routes");
    await wait("routes", () => el("previewPlan"));
    click("previewPlan");
    await wait("preview", () => el("apply"));
    click("apply");
    await wait("created", () =>
      document
        .querySelector(".modalhead")
        ?.textContent.includes("Branch results"),
    );
    check(
      (await send("snapshot", { project })).refs["refs/heads/task/client"],
      "no created branch",
    );
    click("close");
    click("repo");
    await wait("repo", () => el("git"));
    click("git");
    await wait("Action palette", () => el("pickAction"));
    document
      .querySelector('[data-act="category"][data-id="All commands"]')
      .click();
    await wait("Installed commands", () => el("pickAction"));
    const search = document.getElementById("actionSearch");
    search.value = "git status";
    search.dispatchEvent(new Event("input"));
    search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await wait("Git panel", () => el("execute"));
    check(document.getElementById("cmd").value === "status", "command search");
    click("close");
    click("settings");
    set("mode", "terminal");
    click("preferences");
    await wait("settings", () => !document.querySelector("#panel").open);
    check((await send("state")).mode === "terminal", "setting");
    click("home");
    await wait("project picker", () => el("open"));
    await send("smoke_result", { ok: true });
  } catch (e) {
    await send("smoke_result", { ok: false, error: String(e), step });
  }
})();
