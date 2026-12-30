# Branchline · Phase 1 feasibility

29 December 2026 · Desktop release · Research and disposable tests only

**Recommendation — proceed to design review.** A standalone application can use installed Git for repository operations and an optional GitHub connection for collaboration data. GitHub Desktop is unnecessary. The largest uncertainties are performance on wide histories, how teams share plans, and what users expect to see for commands that leave no permanent Git record.

## What we verified

The Windows workspace contains six original light and dark PNGs in [design](./design/) covering project selection, repository view and planning. It has no Git repository or application code. Git 2.55.0.windows.5 and Node 24.21.0 were available. Rust, Cargo and GitHub CLI were not found on PATH. No installation, initialization of this workspace or account access was needed.

| Probe | Observed result | Product consequence |
| --- | --- | --- |
| Create a base, change one line on feature, merge with `--no-ff`, stash a new edit | Three branch commits, two parents on the merge, one stash entry | Render both parents and expose the stash separately |
| Compare the merge to each parent with `git diff --numstat` | One insertion and one deletion against parent one, no change against parent two | Identify the baseline and let users switch parents |
| Verify an old main tip and create a planned branch in one `git update-ref --stdin` transaction | Prepare failed and no branch appeared. Repeating with the current tip succeeded | Check for concurrent changes at apply time |
| Read public GitHub HEAD with `git ls-remote --symref https://github.com/git/git.git HEAD` | Resolved master and its commit ID | Git transport worked independently of the API |
| Anonymous GET to [GitHub repository metadata](https://api.github.com/repos/git/git) | HTTP 403, quota 60, remaining 0 | Keep the graph available and show when metadata can refresh |

Temporary repositories were removed. No private clone, authenticated API call, push, PR creation, or protected branch operation was tested. Those need controlled integration tests in Phase 3.

### Large history probe

In a fresh temporary repository, use `git fast-import` to generate 100,000 linear commits on main with an empty tree, increasing timestamps and identical six-byte subjects. Confirm the count with `git rev-list --count main`. Time three separate Git processes from Node, including process launch and output capture.

```sh
git log --branches --topo-order -n 250 --format=%H%x00%P%x00%at%x00%s
```

Each call returned 25,000 ASCII bytes. Elapsed times were **304, 440 and 520 ms**. This measures one query on this machine. It excludes files, merges, rendering and memory measurement. A row limit controls output size but traversal can still be expensive. Never run this query on every hover or pan.

## Two modes, one repository model

### Repository view

Git history is a directed acyclic graph. Commits store ordered parents. Branches are movable names that can share a tip. A commit can belong to multiple histories. Git cannot reliably recover the branch where someone originally authored it. Use stable lanes for readability, retain every merge edge and mark history boundaries explicitly.

| Interaction | Source and behavior |
| --- | --- |
| Open or refresh | Discover worktree, common Git directory, HEAD and shallow state. Read [refs](https://git-scm.com/docs/git-for-each-ref) including local branches, remote tracking refs and tags. Handle empty repositories, detached HEAD and bare repositories. |
| Draw and navigate | Stream [history](https://git-scm.com/docs/git-log) in topological order from selected tips, including detached HEAD when relevant. Keep full object IDs and ordered parent IDs. Carry unresolved edges across pages. Refresh the snapshot when tips change. |
| Hover or keyboard focus | Use the cached short ID, subject, author, timestamp and matching labels. No network request. |
| Select a commit | Load full message, author and committer, dates, parents, refs, file status and statistics. Expand patches per file. Link PRs and checks if available. |
| Compare | Default to first parent, offer each parent, compare a root with the empty tree, and support arbitrary A to B. Label merge-base to B separately. Use [Git diff](https://git-scm.com/docs/git-diff) with binary, rename, deletion and submodule handling. Warn before loading huge patches. |
| Inspect local changes | Use [porcelain v2 status](https://git-scm.com/docs/git-status) with NUL delimiters. Distinguish staged, unstaged, untracked and conflicted paths. Display when an expensive scan is deferred. |

### Planning view

Allow a blank plan before the first commit or start from a snapshot of existing refs. Store plans separately from Git in versioned local data with portable JSON import and export as a proposed starting point. Team synchronization needs a product decision.

1. Give each planned item a stable ID, branch name, starting ref or plan ID, optional pinned commit, intended merge target, dependencies, owner, status and notes. Keep layout coordinates separate from dependencies.
2. Validate names with `git check-ref-format --branch`. Check cycles, missing bases, case and path collisions, existing names and moved refs. Keep future work whose base has no commit pending.
3. Preview exactly which local refs would be created and at which commits. Two planned branches starting together can point to the same commit. A task dependent on future code must wait for that code. Never fabricate commits to make the graph match the plan.
4. On explicit apply, use [transactional ref updates](https://git-scm.com/docs/git-update-ref) with verify and create operations. Reject stale inputs, reload and ask for a new preview. No checkout is needed. Publishing, merging and deleting are separate operations. A local transaction cannot guarantee remote success.
5. Reconcile each item with live evidence. A deleted ref may represent merged or abandoned work. Squash and rebase can break ancestry matches. Show uncertainty and allow manual linking to PRs.

**Example** — Plan an API branch from main and a client branch that needs the finished API. Create only the API branch now. Once its PR merges, resolve the updated main tip, preview the client branch and create it after confirmation. The planned dependency remains visible even after the API branch disappears.

## Supporting the full Git command set

Use the installed Git executable as the compatibility layer. Discover available commands with `git help -a` and expose an advanced terminal with native prompts, editors, pagers, aliases and extensions. Run the user's explicit command in the selected repository. Structured actions should call Git with argument arrays. Refresh after commands and external changes. Terminal coverage and dedicated graphical controls are separate acceptance criteria to settle in Phase 2.

| Operation | What the application can show |
| --- | --- |
| Init, clone, fetch, pull, push, remote, branch, switch, tag, worktree | Progress, changed refs, upstream divergence and active worktrees. Fast-forward moves a ref without a merge commit. |
| Add, restore, commit, amend, reset, clean | Index and file changes, new or replaced tips, preview of affected paths and destructive consequences |
| Merge, rebase, cherry-pick, revert, bisect | Current operation, conflicts, appropriate continue, skip or abort actions, resulting history |
| Stash push, list, show, apply, pop, drop | Separate stash list with base, patch and conflicts. Refresh after a failed pop. |
| Config, inspection, maintenance, custom commands | Command result and relevant state changes. Some operations produce no graph event. |

[Reflogs](https://git-scm.com/docs/git-reflog) are local and expire. A clone cannot supply a complete historical command log. Record only operations Branchline observes, with redacted summaries and retention controls. Mark externally detected changes without guessing the command. Never promise recovery of discarded untracked files.

## GitHub without Desktop

* **Git transport** — Use clone, fetch, pull and push over HTTPS with [Git Credential Manager](https://docs.github.com/en/get-started/git-basics/caching-your-github-credentials-in-git) or configured SSH. Allow local repositories and other hosts without GitHub sign-in. Resolve the selected remote explicitly for forks and multiple remotes.
* **Account connection** — Register a GitHub App and enable [device flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app). Open verification in the system browser, respect polling intervals and expiry, and handle cancellation or revocation. Store credentials in the OS credential vault. Never bundle a private key or client secret. API authorization and Git transport credentials can differ.
* **Access** — Start with repository metadata and read access to [pull requests](https://docs.github.com/en/rest/pulls/pulls) and [check runs](https://docs.github.com/en/rest/checks/runs). Add commit status or issue access when used. Request write permissions only for enabled remote actions. App installation, user rights, organization policy and branch rules still apply. Surface rejection reasons and offer a PR where appropriate.
* **Refresh** — Load open PRs per repository, match by head repository plus ref and SHA, and request checks for visible tips. Paginate, use conditional requests and cache by account and repository. Respect [rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) and [retry guidance](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). Distinguish quota exhaustion from permission failures. Preserve last-known values with timestamps. Avoid background polling while idle.
* **Manager access** — A remote-only summary can show hosted branches, reviews and checks. Local changes, stashes and unpublished plans require local access or explicit sharing. Prefer local history for full comparisons because [hosted comparisons](https://docs.github.com/en/rest/commits/commits#compare-two-commits) have response limits.

Show planned items by owner, blocked dependencies, open and merged PRs, review requests, failing checks, and last sync time. Count completion against explicit plan items with a defined done rule. For example, three confirmed completions out of eight planned items means 3/8 complete. Commit volume alone cannot measure effort or delivery.

## Architecture and resource use

**Candidate** — Rust core shared by a [Tauri desktop shell](https://v2.tauri.app/concept/architecture/) and a later terminal client. Use a canvas for visible graph geometry and accessible controls for details and navigation. Test actual WebView memory before committing to this stack. The CLI should run independently of the desktop process.

* Keep Git execution, graph layout, planning, GitHub access and presentation separate. Use a bounded worker queue, serialize writes per common repository, and cancel superseded reads. After interrupted writes inspect actual state before offering recovery.
* Cache immutable commit data by repository and object ID. Store changing refs separately. Limit in-memory pages, patch bytes and disk cache. Avoid loading all history or file contents at startup. Use a resumable walk for deep scrolling.
* Batch file events, watch refs and index changes, refresh on focus and provide manual refresh. Avoid recursive scans of huge worktrees while idle. In low-resource mode defer untracked scans, network refresh, rename detection and prefetch. Keep deferred state visible.
* Treat repository content as untrusted. Escape text and terminal control characters in rendered details. Disable external diffs and text conversion for previews. Avoid automatic execution of project scripts, hooks or repository-defined helpers on untrusted projects. Review trust boundaries before enabling writes. Keep tokens and private code out of telemetry.
* For AI workflows, consider machine-readable summaries and plan validation through the same core. Imported plans are data. Preview mutations and require explicit user intent. No external AI service is required.

### Verification before release

| Test group | Evidence required |
| --- | --- |
| Correctness | Compare refs, parent order, status, patches and exit codes to native Git. Include roots, octopus merges, force pushes, unusual paths, binary files, shallow and partial clones, worktrees and submodules. |
| Safety | Exercise conflicting merges, abort and retry, stale plans, simultaneous edits, cancelled commands, locked refs, denied pushes and interrupted publishing. Verify unaffected files and refs. |
| GitHub | Test sign-in, expiry, private repositories, forks, missing permissions, offline use, pagination, quota recovery, PR lifecycle and checks in a dedicated test repository. |
| Performance | Measure cold and warm first graph, interaction latency, idle CPU, total process-tree memory including Git and WebView, disk I/O and cache growth. Test 100k and 1M commits, thousands of refs, wide merges and a large dirty worktree. Compare normal, low-resource and later CLI modes on the same hardware. |

Set numeric budgets after measuring a prototype on target hardware. Phase 1 establishes feasibility only. It does not certify memory consumption or full command coverage.

## Approval checkpoints

1. **Phase 1** — Review these findings and approve design analysis.
2. **Phase 2** — Inspect all six PNGs, map controls to backend actions, clarify ambiguous behavior and record decisions in UI and backend Markdown files. Replace blue accents with Git orange across both themes. Check contrast, keyboard access and non-color indicators. Resolve plan sharing, command coverage, GitHub write scope and target hardware.
3. **Phase 3** — Build the backend with a minimal test interface. Report passing, failing and untested behavior against the agreed command matrix.
4. **Phase 4** — Implement the approved screens and interactive graph. Obtain approval before final verification.
5. **Phase 5** — Run end-to-end, visual, performance and recovery checks against the requirements.

Release 2 repeats the process for an interactive terminal graph with keyboard controls, selection, comparisons and planning. Then package and test Linux distributions and assess macOS CLI builds, credentials and terminal compatibility.
