const { chromium } = require("playwright-core"),
  path = require("path"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
        viewport: { width: 1360, height: 900 },
      }),
      errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript(() => {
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
            items: ["release/2.8", "feature/usage-export", "docs/rollout"].map(
              (name, i) => ({
                id: String(i + 1),
                name,
                owner: i === 2 ? null : "Maya Chen",
                base: i === 0 ? "main" : "develop",
                date: "2027-10-02",
                notes: i
                  ? "Prepare changes."
                  : "Cut the release branch from main once the planned work is ready.",
                dependencies: [],
              }),
            ),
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
    await click("forget");
    assert.equal(await page.inputValue("#removalMode"), "keep");
    await page.selectOption("#removalMode", "recycle");
    await click("confirmRemoval");
    await page.locator('#ask [value="cancel"]').click();
    await click("close");
    assert.equal(await page.locator(".repo").count(), 4);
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
    await capture("plan");
    await click("theme");
    await capture("plan-dark");
    await click("addBranch");
    await page.fill("#itemName", "demo/new");
    await click("commitItem");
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
