const { chromium } = require("playwright-core"),
  path = require("path"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const context = await browser.newContext({
        viewport: { width: 1360, height: 900 },
      }),
      page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await context.addInitScript(() => {
      const names = [
        "Atlas Platform",
        "Relay API",
        "Beacon Web",
        "Orbit Design System",
      ];
      const now = Date.now() / 1000;
      const projects = names.map((title, i) => ({
        id: String(i),
        path: "C:\\Test\\" + title,
        github: "northstar-labs/" + title.toLowerCase().replaceAll(" ", "-"),
        opened: now - [120, 3600, 86400, 259200][i],
      }));
      const db = {
        projects,
        mode: "hybrid",
        plans: {
          p: {
            id: "p",
            title: "Release 2.8 plan",
            schema: 1,
            release: "Release 2.8",
            project: "0",
            revision: 1,
            canvas: {
              "base:main": {
                commits: [{ title: "Project setup", done: true }],
              },
              "item:2": { commits: [{ title: "Accounts API", done: false }] },
            },
            items: ["frontend", "backend"].map((name, i) => ({
              id: String(i + 1),
              name,
              owner: i === 2 ? null : "Maya Chen",
              base: "main",
              mergeTarget: "main",
              phase: 1,
              date: "2027-10-02",
              notes: i
                ? "Prepare changes."
                : "Build the homepage and account screens.",
              dependencies: [],
            })),
          },
        },
      };
      const rows = [],
        refs = {};
      let count = 0;
      for (const [lane, n, start, parent] of [
        [0, 13, 0, null],
        [1, 9, 3, "0-2"],
        [2, 6, 6, "1-1"],
        [3, 5, 7, "1-3"],
      ]) {
        const name = [
          "main",
          "develop",
          "feature/auth-refresh",
          "fix/rate-limit",
        ][lane];
        for (let i = 0; i < n; i++) {
          const id = lane + "-" + i,
            tip = i === n - 1;
          rows.push({
            id,
            lane,
            parents: i ? [lane + "-" + (i - 1)] : parent ? [parent] : [],
            time: now - 6 * 86400 + (start + i) * 43200,
            labels: tip ? ["refs/heads/" + name] : [],
            author: "Maya Chen",
            subject: "Merge auth refresh",
          });
          if (tip) refs["refs/heads/" + name] = id;
        }
      }
      rows.sort((a, b) => b.time - a.time);
      window.__TAURI__ = {
        core: {
          invoke: async (_, { op, q }) => {
            if (op === "version") return "0.1.1";
            if (op === "checkUpdate")
              return window.updateFixture || { current: "0.1.1" };
            if (op === "installUpdate") {
              window.installRequest = q;
              throw Error("Invalid Branchline update signature");
            }
            if (op === "projectPreview" && window.delayProject === q.project) {
              await new Promise((resolve) => (window.finishPreview = resolve));
              return { history: { rows: [] } };
            }
            if (op === "overview" && window.staleOverview)
              return {
                error: "Rate limited",
                stale: {
                  open: 3,
                  merged: 2,
                  pulls: [],
                  asOf: "2026-12-20T10:00:00Z",
                },
              };
            if (op === "graph") window.graphQuery = q;
            if (op === "saveExport") {
              window.lastExport = q;
              return !window.cancelSave;
            }
            if (op === "export") return structuredClone(q.plan);
            if (op === "openReview") {
              window.lastReview = q;
              return;
            }
            if (op === "reviewTitle") {
              window.reviewTitle = q.title;
              return;
            }
            if (op === "visit") {
              window.lastVisit = q.url;
              return;
            }
            if (op === "device") {
              if (q.code === "test-poll")
                return { connected: true, login: "device-user" };
              return {
                user_code: "TEST-CODE",
                device_code: "test-poll",
                interval: 0.3,
                expires_in: 60,
              };
            }
            if (op === "tokenLogin") {
              if (q.token !== "fixture-valid") throw Error("GitHub 401");
              return { connected: true, login: "fixture" };
            }
            const r = {
              catalog: [
                "checkout",
                "status",
                "cherry-pick",
                "branch",
                "stash",
                "push",
                "pull",
              ],
              usage: { options: [], help: "Test command" },
              prepare: { directory: projects[0].path },
              deviceConfigured: !!window.configured,
              chooseFolder: projects[0].path,
              localRemotes: [projects[0].github],
              register: projects[0],
              state: db,
              opened: db,
              authState: true,
              projectPreview: { history: { rows } },
              summary: {
                commits: 148,
                active: 12,
                branches: 12,
                contributors: 9,
              },
              snapshot: {
                refs,
                head: "0-12",
                branch: "refs/heads/main",
                remotes: ["origin"],
                fetchHeadModified: new Date(Date.now() - 120000).toISOString(),
              },
              graph: { rows },
              overview: { open: 6, merged: 5, pulls: [] },
              inspect: {
                id: q.id,
                author: ["Maya", "a@b", "today"],
                committer: ["Maya", "a@b", "today"],
                parents: [],
                message:
                  "Merge auth refresh\n\nMerge token rotation and session refresh updates into main.",
              },
              compare: q.file
                ? { patch: "@@ -1 +1 @@\n-old\n+new" }
                : {
                    base: "before",
                    target: "after",
                    files: [
                      { path: "hello", added: 1, deleted: 1, status: "M" },
                      { path: "another", added: 1, deleted: 1, status: "M" },
                    ],
                  },
              validate: {},
              save: { ...q.plan, revision: 2 },
            };
            if (!(op in r)) throw Error("Unexpected API request " + op);
            return structuredClone(r[op]);
          },
        },
      };
    });
    await page.goto(
      require("node:url").pathToFileURL(path.resolve("ui/index.html")).href,
    );
    const click = async (a) =>
      page
        .locator('[data-act="' + a + '"]:visible')
        .first()
        .click({ timeout: 3000 });
    async function capture(name) {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(140);
      await page.screenshot({ path: ".tools/" + name + ".png" });
      const over = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            "main,.board,.identity,.tools,.workspace,.legend,.projecthead",
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 2)
          .map((n) => n.className),
      );
      assert.deepEqual(over, [], name + " horizontal overflow " + over);
    }
    await page.locator(".current").waitFor({ timeout: 4000 });
    await capture("picker");
    await page.evaluate(() => (window.delayProject = "1"));
    await page.locator('.repo[data-id="1"]').click();
    await page.waitForFunction(() => !!window.finishPreview);
    await page.locator('.repo[data-id="0"]').click();
    await page.waitForFunction(() =>
      document
        .querySelector("#previewStats")
        .textContent.includes("148 commits"),
    );
    await page.evaluate(() => window.finishPreview());
    assert.match(await page.textContent("#previewStats"), /148 commits/);
    assert.equal(await page.evaluate(() => graph.layout.nodes.length), 33);
    await click("forget");
    assert.equal(await page.inputValue("#removalMode"), "keep");
    await page.selectOption("#removalMode", "recycle");
    await click("confirmRemoval");
    await page.locator('#ask [value="cancel"]').click();
    await click("close");
    assert.equal(await page.locator(".repo").count(), 4);
    await click("settings");
    await click("checkUpdate");
    assert.match(await page.textContent("#updateStatus"), /up to date/);
    await click("close");
    await page.evaluate(async () => {
      window.updateFixture = { version: "0.1.2", notes: "New <features>" };
      await startUpdates();
    });
    assert.match(await page.textContent("#panel"), /New <features>/);
    await click("laterUpdate");
    await page.evaluate(() => startUpdates());
    assert.equal(await page.locator("#panel").isVisible(), false);
    await click("settings");
    await click("checkUpdate");
    await click("installUpdate");
    assert.equal(
      await page.evaluate(() => window.installRequest.version),
      "0.1.2",
    );
    assert.match(
      await page.textContent("#panel"),
      /Invalid Branchline update signature/,
    );
    await click("close");
    await page.evaluate(() => {
      availableUpdate = null;
      window.updateFixture = null;
    });
    await click("settings");
    await click("login");
    await click("visit");
    assert.match(
      await page.evaluate(() => window.lastVisit),
      /contents=read&pull_requests=read/,
    );
    await page.fill("#githubToken", "fixture-invalid");
    await click("tokenLogin");
    await page.waitForSelector("#issue:not([hidden])", { timeout: 3000 });
    assert.equal(await page.inputValue("#githubToken"), "");
    await page.fill("#githubToken", "fixture-valid");
    await click("tokenLogin");
    await page.waitForSelector("#panel", { state: "hidden", timeout: 3000 });
    assert.match(await page.textContent("#toast"), /@fixture/);
    await page.evaluate(() => (window.configured = true));
    await click("settings");
    await click("login");
    assert.equal(await page.locator("#githubToken").isVisible(), false);
    await click("deviceLogin");
    await page.waitForFunction(
      () => window.lastVisit === "https://github.com/login/device",
      null,
      { timeout: 3000 },
    );
    assert.match(await page.textContent("#panel"), /TEST-CODE/);
    await page.waitForFunction(
      () =>
        document.querySelector("#toast").textContent.includes("@device-user"),
      null,
      { timeout: 3000 },
    );
    await click("theme");
    await capture("picker-dark");
    await click("theme");
    await click("addProject");
    await click("local");
    await page.waitForFunction(
      () =>
        document.querySelector("#slug")?.value ===
        "northstar-labs/atlas-platform",
      null,
      { timeout: 3000 },
    );
    assert.equal(await page.inputValue("#folder"), "C:\\Test\\Atlas Platform");
    await click("register");
    await page.waitForSelector(".board canvas", { timeout: 3000 });
    await page.locator("#toast").waitFor({ state: "hidden", timeout: 6500 });
    await capture("repo");
    const checkImage = async (name) => {
      const output = await page.evaluate(() => window.lastExport);
      assert.equal(output.format, "png");
      const image = Buffer.from(output.data, "base64");
      assert.equal(image.toString("ascii", 1, 4), "PNG");
      assert.ok(image.readUInt32BE(16) >= 1600);
      fs.writeFileSync(".tools/" + name + ".png", image);
    };
    await click("exportRepo");
    await checkImage("history-export");
    await page.evaluate(async () => {
      db.low = true;
      window.staleOverview = true;
      await refresh();
    });
    assert.equal(await page.evaluate(() => window.graphQuery.limit), 100);
    await click("summaryNote");
    assert.match(await page.textContent("#panel"), /Rate limited/);
    await click("close");
    assert.match(
      await page.textContent("#side"),
      /Cached GitHub activity.*2026/,
    );
    await page.evaluate(() => (window.staleOverview = false));
    await click("summaryNote");
    await click("refreshSummary");
    await page.waitForFunction(() => hosted.open === 6);
    assert.doesNotMatch(
      await page.textContent("#side"),
      /Cached GitHub activity/,
    );
    await page.evaluate(() => (db.low = false));
    for (const range of ["7", "all"]) {
      await click("dates");
      await page.selectOption("#period", range);
      await click("setDates");
      await page.waitForSelector(".board canvas", { timeout: 3000 });
      assert.equal(
        await page.evaluate(() => window.graphQuery.since === 0),
        range === "all",
      );
    }
    const point = await page.evaluate(() => {
      const t = graph.targets.find((t) => t.n.id === "0-5");
      return { x: t.x, y: t.y };
    });
    await page.locator(".board canvas").click({ position: point });
    assert.equal(await page.locator("#panel").isVisible(), false);
    assert.equal(
      await page.locator('#side [data-act="details"]').getAttribute("data-id"),
      "0-5",
    );
    await click("details");
    await page.waitForSelector(".diff", { timeout: 3000 });
    const diffBefore = await page.textContent(".diff");
    await click("expandDetails");
    assert.ok(await page.locator("#panel.expanded").isVisible());
    assert.equal(await page.textContent(".diff"), diffBefore);
    await capture("commit-popup");
    await click("expandDetails");
    assert.ok(await page.locator("#panel.drawer:not(.expanded)").isVisible());
    async function detach(id) {
      await click("openReview");
      const seed = await page.evaluate(() => window.lastReview);
      assert.equal(seed.commit, id);
      assert.equal(await page.locator("#panel").isVisible(), false);
      const review = await context.newPage();
      review.on("pageerror", (e) => errors.push(String(e)));
      await review.setViewportSize({ width: 530, height: 690 });
      await review.addInitScript(
        (data) => (window.branchlineReview = data),
        seed,
      );
      await review.goto(page.url());
      await review.waitForFunction(() => window.reviewTitle, null, {
        timeout: 3000,
      });
      assert.equal(await review.inputValue("#target"), id);
      assert.equal(await review.textContent(".diff"), diffBefore);
      return review;
    }
    await page.locator('[data-act="file"]').nth(1).click();
    const first = await detach("0-5");
    assert.equal(await first.textContent("#diffTools code"), "another");
    const another = await page.evaluate(() => {
      const t = graph.targets.find((t) => t.n.id === "0-6");
      return { x: t.x, y: t.y };
    });
    await page.locator(".board canvas").click({ position: another });
    await click("details");
    await page.waitForSelector(".diff", { timeout: 3000 });
    const second = await detach("0-6");
    assert.equal(await second.textContent("#diffTools code"), "hello");
    await first.locator('[data-act="split"]').click({ timeout: 3000 });
    assert.equal(await first.locator(".diff.side").count(), 0);
    assert.ok(await second.locator(".diff.side").count());
    assert.equal(await first.inputValue("#target"), "0-5");
    await second.screenshot({ path: ".tools/floating.png" });
    await first.close();
    await second.close();
    assert.match(
      await page.locator('[data-act="dates"]').innerText(),
      /All history/i,
    );
    await click("repoMenu");
    await capture("actions");
    const search = page.locator("#actionSearch");
    await search.fill("checkout");
    await search.press("Enter");
    await page.selectOption("#param-branch", "develop", { timeout: 3000 });
    await click("reviewAction");
    assert.match(await page.textContent("#ask"), /switch.*develop/);
    await page.locator('#ask [value="cancel"]').click();
    await click("advancedGit");
    assert.equal(await page.inputValue("#arg0"), "develop");
    await click("backActions");
    assert.equal(await search.inputValue(), "checkout");
    await page.locator('[data-act="category"][data-id="Stash"]').click();
    assert.match(await page.textContent("#matches"), /Pop latest stash/);
    await search.fill("zzzzzzzz");
    await search.press("Enter");
    assert.match(await page.textContent("#matches"), /No matches/);
    await search.fill("stash");
    await search.press("ArrowDown");
    assert.equal(
      await page.locator("#matches .highlight").getAttribute("data-id"),
      "1",
    );
    await search.fill("git stash pop");
    await search.press("Enter");
    assert.equal(await page.textContent("#liveCommand"), "git stash pop");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+k");
    await page.locator('[data-act="category"][data-id="All commands"]').click();
    await search.fill("git cherry-pick");
    await search.press("Enter");
    assert.equal(
      await page.inputValue("#cmd", { timeout: 3000 }),
      "cherry-pick",
    );
    await click("close");
    await click("theme");
    await capture("repo-dark");
    const badge = page.locator("#branchCount");
    await badge.hover({ timeout: 3000 });
    const keyRows = page.locator("#branchColors button");
    assert.equal(await keyRows.count(), 4);
    const swatches = await keyRows.evaluateAll((items) =>
      items.map((item) => item.style.getPropertyValue("--branch")),
    );
    assert.equal(new Set(swatches).size, 4);
    await capture("branch-colors");
    await keyRows.nth(1).hover({ timeout: 3000 });
    assert.equal(
      await page.evaluate(() => graph.highlight),
      "refs/heads/develop",
    );
    await keyRows.nth(1).click();
    assert.equal(await page.evaluate(() => graph.options.selected), "1-8");
    assert.equal(await page.locator("#branchColors").isVisible(), false);
    await badge.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    assert.equal(await badge.getAttribute("aria-expanded"), "false");
    await page.mouse.move(5, 5);
    await click("filters");
    await click("pickNone");
    await page.locator('#items input[value="refs/heads/develop"]').check();
    await click("setFilters");
    await page.waitForSelector(".board canvas", { timeout: 3000 });
    await badge.hover();
    assert.equal(await keyRows.locator("small").count(), 3);
    assert.equal(
      await page.evaluate(
        () => graph.layout.nodes.find((n) => n.id === "1-8").color,
      ),
      swatches[1],
    );
    await click("filters");
    await click("pickAll");
    await click("setFilters");
    await page.waitForSelector(".board canvas", { timeout: 3000 });
    const lanes = await page.evaluate(() => {
      const fixture = [
        [
          "v2",
          ["feature"],
          ["refs/heads/fix-v2", "refs/remotes/origin/fix-v2"],
        ],
        ["merge", ["base", "feature"], ["refs/remotes/origin/fix-v1"]],
        ["feature", ["v1"], []],
        ["v1", ["base"], ["refs/heads/fix-v1"]],
        ["base", ["root"], []],
        ["root", [], ["refs/heads/main", "refs/remotes/origin/main"]],
      ].map(([id, parents, labels]) => ({ id, parents, labels, lane: 0 }));
      graph.options.rows = fixture.map((row, i) => ({
        ...row,
        time: Date.now() / 1000 - i * 86400,
      }));
      graph.layout = graphLayout(graph.options.rows, null, graph.w, graph.h);
      graph.paint();
      const layout = graph.layout;
      return {
        rows: Object.fromEntries(layout.nodes.map((n) => [n.id, n.y])),
        edges: layout.edges.length,
        bypass: layout.edges.some((e) => e.bypass),
      };
    });
    assert.equal(new Set(Object.values(lanes.rows)).size, 3);
    assert.equal(lanes.rows.v1, lanes.rows.merge);
    assert.equal(lanes.rows.feature, lanes.rows.v2);
    assert.equal(lanes.edges, 6);
    assert.ok(lanes.bypass);
    await page
      .locator(".board canvas")
      .screenshot({ path: ".tools/three-branches.png" });
    await click("theme");
    await click("details");
    await page.waitForSelector(".diff", { timeout: 3000 });
    await click("split");
    await click("close");
    await click("planning");
    await page.evaluate(() => {
      window.fixtureSnap = snap;
      snap = {};
      startPlan(blankPlan());
    });
    const line = page.locator('.planRail[data-branch="main"]');
    await line.hover({ position: { x: 95, y: 12 }, timeout: 2500 });
    assert.ok(await page.locator(".ghostCommit").isVisible());
    await page.mouse.down();
    await page.mouse.up();
    const initial = page.locator(".phasePoint.step").first();
    assert.equal(await initial.innerText({ timeout: 2500 }), "Initial commit");
    const pullPoint = async (el, dx, dy) => {
      const rect = await el.boundingBox();
      const x = rect.x + rect.width / 2,
        y = rect.y + rect.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 12 });
      await page.mouse.up();
    };
    await pullPoint(initial, 128, -104);
    await page.locator("#itemName").fill("frontend", { timeout: 2500 });
    await click("commitItem");
    const rail = page.locator('.planRail[data-branch="frontend"]');
    for (const [idx, title] of ["home-page", "login"].entries()) {
      await rail.click({
        position: { x: 120 * (idx + 1), y: 12 },
        timeout: 2500,
      });
      await page.locator("#commitTitle").fill(title, { timeout: 2500 });
      await click("saveMilestone");
    }
    await pullPoint(page.locator(".phasePoint.step").last(), 140, 104);
    await page.waitForSelector(".phasePoint.merge", { timeout: 2500 });
    assert.equal(await page.evaluate(() => plan.items[0].mergeTarget), "main");
    await page.mouse.move(2, 2);
    await capture("drag-merge");
    const mergeX = await page
      .locator(".phasePoint.merge")
      .evaluate((el) => el.style.left);
    await line.click({ position: { x: 740, y: 12 } });
    await page.locator("#commitTitle").fill("Release notes", { timeout: 2500 });
    await click("saveMilestone");
    assert.equal(
      await page.locator(".phasePoint.merge").evaluate((el) => el.style.left),
      mergeX,
    );
    await pullPoint(page.locator(".phasePoint.merge"), 110, 104);
    assert.equal(await page.inputValue("#itemPhase", { timeout: 2500 }), "2");
    await click("close");
    await click("arrangePlan");
    const positions = await page.evaluate(() => ({
      commits: [...graph.cards.values()].flatMap((n) =>
        n.points.map((p) => p.x),
      ),
      merge: graph.merges[0].at,
    }));
    assert.deepEqual(positions, { commits: [136, 816, 408, 544], merge: 680 });
    await page.evaluate(() => {
      snap = window.fixtureSnap;
      startPlan(db.plans.p);
    });
    await click("toggleTimeline");
    const front = page.locator('[data-node="item:1"]');
    await front.locator(".addStep").click({ timeout: 3000 });
    await page.fill("#commitTitle", "Homepage");
    await click("saveMilestone");
    await front.locator(".commitStep input").check();
    await front.locator(".addStep").click();
    await page.fill("#commitTitle", "Account settings");
    await click("saveMilestone");
    assert.match(await front.innerText(), /1 \/ 2 done/);
    await click("fit");
    await capture("plan");
    const draftBefore = await page.evaluate(() => JSON.stringify(plan));
    await click("exportPlan");
    await click("planBrief");
    const brief = await page.evaluate(() => window.lastExport.data);
    assert.match(brief, /\[x\] Homepage/);
    assert.match(brief, /frontend → main/);
    assert.match(brief, /Maya Chen/);
    assert.doesNotMatch(brief, /item:1/);
    await page.evaluate(() => (window.cancelSave = true));
    await click("exportPlan");
    await click("planImage");
    assert.ok(await page.locator("#panel").isVisible());
    await page.evaluate(() => (window.cancelSave = false));
    await click("planImage");
    await checkImage("cards-export");
    assert.equal(await page.evaluate(() => JSON.stringify(plan)), draftBefore);
    await click("theme");
    await capture("plan-dark");
    await click("toggleTimeline");
    assert.equal(await page.locator(".phasePoint.merge").count(), 2);
    assert.equal(await page.locator(".phasePoint.step").count(), 4);
    await click("nextPhase");
    assert.equal(await page.inputValue("#itemPhase"), "2");
    assert.equal(await page.inputValue("#itemBase"), "main");
    assert.equal(await page.inputValue("#mergeTarget"), "");
    await page.fill("#mergeTarget", "main");
    await page.fill("#itemName", "payments");
    await click("commitItem");
    await page
      .locator(".phasePoint.branch")
      .filter({ hasText: "payments" })
      .click({ timeout: 3000 });
    await page.locator('#panel [data-act="milestone"]').click();
    await page.fill("#commitTitle", "Checkout");
    await click("saveMilestone");
    assert.equal(await page.locator(".phasePoint.merge").count(), 3);
    assert.equal(await page.locator(".phaseBar").count(), 2);
    await capture("timeline");
    await click("arrangePlan");
    const arranged = await page.evaluate(() => JSON.stringify(plan));
    await click("arrangePlan");
    assert.equal(await page.evaluate(() => JSON.stringify(plan)), arranged);
    await click("exportPlan");
    await click("planImage");
    await checkImage("timeline-export");
    await click("toggleTimeline");
    const drag = async (locator, dx, dy) => {
      const box = await locator.boundingBox();
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 8 });
      await page.mouse.up();
    };
    await drag(front.locator(".nodeHead"), 20, 10);
    assert.ok(await page.evaluate(() => plan.canvas["item:1"].position));
    await front
      .locator(".output")
      .dragTo(page.locator('[data-node="item:2"] .input'), { timeout: 3000 });
    assert.equal(
      await page.inputValue("#itemBase", { timeout: 3000 }),
      "item:1",
    );
    await click("close");
    await drag(front.locator(".output"), 82, 88);
    await click("forkNode");
    assert.equal(await page.inputValue("#itemBase"), "item:1");
    await page.fill("#itemName", "demo/new");
    await click("commitItem");
    await page.waitForSelector(".branchNode:nth-of-type(5)", { timeout: 3000 });
    await click("save");
    await page.setViewportSize({ width: 740, height: 650 });
    await capture("narrow");
    await click("repo");
    await capture("smallrepo");
    await click("repoMenu");
    await capture("small-actions");
    assert.equal(
      await page
        .locator("#panel")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
    );
    await click("close");
    await click("home");
    await capture("smallpicker");
    assert.deepEqual(errors, []);
    console.log(
      "Reference viewports, narrow windows, themes, details, comparison and draft checks passed",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
