# Desktop backend specification

Phase 2 · Proposed contracts for the [screens](./ui.md) reflect the [confirmed scope](./phase-2.md). No implementation or performance guarantee is implied.

## Feasibility by feature

| Feature | Source of truth | Constraint |
| --- | --- | --- |
| Project list, selection, preferences | Local application data | Paths move and multiple worktrees can share one Git directory |
| Live graph and commit inspector | Git objects, refs and worktree state | A branch label can move. Original branch ownership is generally unknowable |
| Planning canvas and owner cards | Versioned plan documents | A dependency on future code has no commit to reference yet |
| Review and check status | GitHub API for a selected remote | Account permissions, pagination and freshness are independent of fetch |
| Command activity | Git process output, state changes and available reflogs | Commands run elsewhere may leave no identifiable event |

The visible screens are feasible with the Phase 1 architecture. A complete history graph requires access to the relevant Git objects. GitHub projects can use hosted summaries, branch creation and PR management independently of a clone. Plans remain local with file-based sharing.

## Proposed service boundaries

Expose typed requests from a shared core to the desktop shell. Keep viewport, hover and drawing in the UI. Use opaque project IDs scoped to registered paths. Return a request ID, project ID, snapshot revision, freshness and warnings with results. Long jobs emit progress and completion. Ignore late responses after project, revision or filter changes.

| Contract | Key inputs | Result and side effects |
| --- | --- | --- |
| listProjects / previewProject | workspace, search, project ID | Cached cards ordered by last opened, one bounded preview on demand |
| registerProject / openProject | selected folder, clone destination, remote or draft | Resolve worktree, common directory, HEAD, remotes and capability flags. Only explicit clone or init creates a repository |
| readSnapshot | project, worktree | Local heads, remote tracking refs, tags, selected upstream, detached or unborn state, shallow boundary, operation in progress and last successful fetch |
| readGraph | snapshot, selected tips, interval, cursor, budget | Ordered commits with full IDs, parent IDs, labels, hover metadata, boundary edges and continuation cursor |
| readSummary | snapshot, interval, account, remote | Independent metric values with scope, as-of time and completeness |
| readCommit / compare / readPatch | object ID, baseline, target, comparison mode, path, byte budget | Full metadata, file status, line totals and selected patch chunks. No checkout |
| fetchUpdates | project, remote | Refresh tracking refs, invalidate affected snapshots, report Git and API results separately |
| loadPlan / validatePlan / savePlan | plan ID, expected version, draft | Structured field errors or new local revision. No Git writes |
| inspectOperation / runOperation | operation, selected targets, expected state, confirmation | Typed preview where possible, streamed output, exit status, conflict and recovery state, refreshed snapshot |

Use local storage for the recent index, per-project preferences, snapshots and draft versions. Keep durable drafts independent of disposable caches. Use atomic writes with conflict detection. Protect account tokens in the OS vault and isolate cached remote results by account and repository. Forgetting a project does not delete its folder or drafts.

## Graph construction

1. Resolve selected tips to immutable IDs at query start. Group identical tips and retain all labels. Include HEAD separately when detached. Exclude stash, symbolic remote HEAD and non-commit objects from ordinary branch counts.
2. Traverse in topological order, storing each commit once with its complete ordered parent list. Prefer continuing the first parent on the current lane, allocate lanes for other parents, and join at shared ancestors. Stable tie breaks use selected default branch then full ref name. Layout is a display choice.
3. Render parents left of children even when timestamps are skewed. Use date guides for orientation. Mark filtered or unloaded ancestry explicitly. Never join unrelated points across an omitted region. Keep topology independent of message text such as “Merge”.
4. Continue a bounded walk across pages. Preserve frontier edges and positions on expansion. Expire cursors when tips or filters change. Keep a selection by full ID when still visible. A stale or removed selection gets a clear message.
5. Load patches only after file selection. Parse paths using NUL-delimited Git output, keep IDs at native length, and disable external diff and text conversion for automatic previews. For merges offer each parent. For root commits use an empty tree. Explain missing objects and ambiguous merge bases instead of guessing.

## Proposed metric definitions

The PNG shows four visible branches, twelve active branches and a summary across all branches. The graph filter changes visible lanes only. The time filter updates activity metrics. Use today and the previous six local calendar days for the default, with an inclusive start and exclusive next midnight. Display exact dates and timezone. Use “Last 7 days” when this differs from the calendar week.

| Metric | Calculation |
| --- | --- |
| Branches | Count local heads plus selected remote branches without a corresponding tracked local branch. Retain both underlying refs and expose divergence. Exclude tags. Count visible branch identities using the same rule. |
| Commits | Count distinct commit IDs reachable from the project branch tips with committer time in range. Include merges once. Reuse the default range for picker activity. |
| Active branches | Count branch identities with at least one tip committed in range. This measures tip recency. An old commit pushed today may be missed. |
| Contributors | Distinct normalized author email identities over counted commits, using available mailmap mappings. Do not expose addresses in summary cards. |
| Open PRs | Current open PRs for the selected base repository, including drafts. Label as current regardless of date filter. |
| Merged PRs | Count distinct PRs whose merged timestamp falls in range, excluding closed unmerged PRs. |
| Planned, assigned, unassigned | Count draft branch items. Each has zero or one owner. Assigned plus unassigned equals total. |
| Target release | One when the plan has a release target, otherwise zero. A branch name prefix alone does not define a release. |

Show unknown, loading, stale and incomplete separately from a verified zero. A page of graph results is insufficient for an exact total. Compute aggregates asynchronously from deduplicated history, cache by tip set and period, and expose coverage for shallow clones. Commit counts cannot establish project completion.

## Plan model and invariants

* **Plan** holds schema version, stable ID, revision, optional project binding, title, description, optional release, captured base refs and IDs, branch items and layout preferences.
* **Branch item** holds stable ID, proposed ref name, base kind and ID, optional owner identity and display name, date-only target, notes, merge destination, dependency IDs and state. A planned parent and a delivery dependency have different meanings.
* **Validation** checks Git branch names, duplicate refs, prefix collisions, case sensitivity, missing bases, dependency cycles and invalid dates. Renames preserve links by ID. Imported text never executes commands. A virtual base remains pending until explicitly mapped to a real commit.
* **Draft lifecycle** starts clean, becomes dirty on edit, persists an expected revision and returns to clean only after a successful save. Preserve conflicting edits as copies. Reload validates schema and binding. Rebinding or recapturing a moved base requires review.
* **Reconciliation** compares recorded refs and PR evidence with fresh snapshots. Show missing, moved, created and merged evidence independently. Deletion does not prove completion. Keep manually confirmed links for squash or rebase cases.

## Git coverage and runtime safeguards

| Group | Required backend behavior |
| --- | --- |
| Branch, switch, worktree, tag | Verify current tips, collisions, checked-out branches and dirty state. Show target and affected worktree |
| Stage, unstage, restore, commit, amend | Distinguish index and worktree, allow selected paths, surface hook and signing failures |
| Merge, rebase, cherry-pick, revert, bisect | Detect ongoing operation and unmerged paths. Offer only valid continue, skip, resolve or abort actions |
| Stash | List by ID and current selector, inspect patch, push, apply, pop and drop. Recheck selector before changes. Preserve conflict evidence |
| Clone, fetch, pull, push | Identify remote and upstream, display progress, explain rejection and partial success, never silently force or retry a write |
| Reset, clean, delete, history rewrite | Show affected refs and files, dry-run when available and require explicit confirmation. Warn about unrecoverable content |
| Other installed Git commands | Discover available commands, preserve native interactive behavior and refresh state afterward. Document the chosen interface and testing boundary |

Use structured argument arrays and explicit path separators for graphical actions. Verify trust before invoking repository-defined integrations. Serialize writes per common Git directory and recheck expected state to account for external writers. Cancellation triggers inspection of the actual state. Do not automatically discard conflicts or remove Git locks. Sanitize logs and render repository text as data.

## Confirmed workflows

### Plan sharing and application

Export versioned JSON with stable item IDs, named owners, dates, notes, dependencies and base hints. Exclude credentials, machine paths and local account tokens. Import as a separate unbound draft after size, schema, reference and cycle validation. Reconfirm the repository binding before writes. Imported owner names have no authorization effect.

1. **previewBranches** takes a plan revision, selected item IDs, explicit route and destination identity. Resolve dependencies in order against that destination. Show actual base IDs and block unresolved future work, collisions and inaccessible commits. Tie confirmation to that exact preview. Never silently switch destinations.
2. **createLocalBranches** checks expected bases and creates selected refs with one Git update-ref transaction. No checkout or push. **publishBranches** later verifies selected local tips and targets, then pushes only explicitly chosen refs with a create-only expectation for new remote branches. Report actual remote outcomes.
3. **createGitHubBranches** rechecks remote tips before writing. Use GitHub's [create reference endpoint](https://docs.github.com/en/rest/git/refs#create-a-reference) with a fully qualified branch ref and the confirmed commit SHA. Block empty repositories and local-only commits unavailable at the destination. Never substitute a different commit. GitHub checks each creation individually. A base may move between validation and creation, so disclose drift and verify the resulting ref.
4. Record per-item destination, expected ID, observed ID and outcome. Stop dependent work after a failed prerequisite. On timeout read back before retry. Distinguish matching pre-existing state from confirmed creation. Never force-update or automatically delete successful refs to compensate for partial failure.

### Git control modes

Persist the user's choice separately from project data. Route graphical and hybrid actions through the same typed operation layer. Run interactive terminal sessions in a PTY scoped to the selected worktree. Refresh on completion and external changes. Avoid capturing terminal input in logs. Native terminal commands can bypass graphical previews, so explain this boundary.

For graphical mode, maintain a version-aware registry for each command and subcommand with arguments, flags, incompatible options, prompt handling, effects and tests. Compare against installed Git help and report gaps, including aliases and extensions. A terminal fallback alone does not satisfy graphical coverage. Prototype rebase todo editing, patch selection, conflicts and credential prompts early. These are the highest implementation risk. Terminal-only plan application can use an explicit Branchline helper in the terminal that revalidates the preview before executing the same local transaction.

### GitHub management without cloning

Bind hosted projects to host, stable repository ID and account. Resolve capabilities per action using the user's effective access, installation permissions and repository rules. Keep permission failures distinct from missing local objects. Request only needed permissions. Branch creation and PR merging require Contents write, PR creation requires Pull requests write, and some ref writes additionally require Workflows write. See [GitHub refs](https://docs.github.com/en/rest/git/refs#create-a-reference) and [pull requests](https://docs.github.com/en/rest/pulls/pulls).

* **listPullRequests / inspectPullRequest** paginate results and load reviews, checks, mergeability and allowed methods on demand. Unknown mergeability is pending. Surface required merge queues and link to GitHub when the direct action cannot satisfy the rules.
* **createPullRequest** validates published head and base, including fork owner, destination, title, description and draft flag. Submit to the base repository. Detect duplicates and reconcile uncertain responses before resubmission.
* **mergePullRequest** re-reads current PR state, verifies the reviewed head and target, then submits the selected allowed method and expected head SHA to the [merge endpoint](https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request). Honor server rejection and branch rules. Never bypass protections. Recheck after ambiguous responses and claim completion only on confirmed merge.
* Invalidate affected hosted caches after writes. Local remote-tracking refs still reflect the last fetch. Never silently pull or change a checkout after a hosted action.

## Resource constraints and failure handling

Start with one active history walk per open project and 250 rows per request. Cap resident pages and patch bytes. Measure before fixing production limits. Avoid one subprocess per point, per branch or per hover. Suspend background work for hidden projects. Low-resource mode defers untracked scans, rename detection, remote refresh and speculative loading. Show when a result is deferred.

Map failures to actionable states including missing Git, moved project, refused trust, invalid ref, dirty worktree, lock contention, stale snapshot, missing object, conflict, authentication, permission, rate limit, disk full and cancellation. Include affected project and safe retry guidance. Keep successful local data visible during remote failures.

See [Phase 1](./phase-1-feasibility.md) for command references, authentication options and measured query costs.
