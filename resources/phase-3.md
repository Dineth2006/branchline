# Phase 3 · Backend verification

29 December 2026 · Windows x64 · Git 2.55.0.windows.5 · Rust 1.101 · Node 24.21

**Result** — A runnable [Windows workbench](../dist/Branchline.exe) and shared Rust core are available. All 26 integration tests passed in one final run, including two opt-in tests. The separate WebView smoke test, formatting, JavaScript syntax, Clippy with warnings denied and release compilation passed. This establishes the tested behaviors below. Full product acceptance is still open.

See the [run guide](../README.md) for the local build and test commands. Release SHA-256 is `FA694DD3A949AB35371A0E6364AB962AA3C23B70A537BFAA20E6453750D2BCC0`.

## Implementation map

| Component | Responsibility |
| --- | --- |
| [Git adapter](../src/git.rs) | Bounded process output, cancellation, shared worktree write locks, status, refs, graph lanes and pagination, metrics, commit metadata and patches |
| [Planning](../src/plan.rs) and [storage](../src/store.rs) | Versioned local drafts, validated portable documents, named owners, collision checks, transactional creation, separate create-only publishing and atomic workspace saves |
| [GitHub](../src/github.rs) | Account device flow, Windows credential vault, REST reads, branch creation, pull request creation, reviews, checks and guarded merging |
| [Service](../src/service.rs) | Project routing, operation previews and confirmation, settings, superseded history jobs, review state and bounded remote summary cache |
| [Command forms](../src/forms.rs) and [terminal](../src/terminal.rs) | Git help discovery, supplementary metadata, structured arguments and pseudo-terminal sessions |
| [Workbench](../ui/index.html) and [desktop bridge](../src/main.rs) | Minimal interface for testing. List-based history, raw draft editor, structured JSON output and unified patch preview. Canvas and themed screens are Phase 4 work |

## Acceptance evidence

| IDs from [Phase 2](./phase-2.md) | Verification | Boundary |
| --- | --- | --- |
| P01, P02 | Registered, moved, relocated and forgot local projects. The WebView discarded a superseded project preview. | Picker search, miniature graph and ordering UX remain for Phase 4. |
| G01, G02 | Verified ordered parents across page boundaries, shared tips, distinct commit totals, four selected refs out of twelve, four-parent merge, packed refs, index parity and exact date boundaries. | Synthetic repositories. Time filtering uses committer dates. |
| G03, G04 | Compared merge parents, root and binary content, renames, deletion, shallow boundary, detached HEAD and truncated large patches. | Full side-by-side drawing and viewport restoration belong to Phase 4. Submodule status is suppressed in worktree scans. |
| G05 | Local bare remote fetch preserved a dirty file and HEAD. | Network outages were simulated separately. |
| D01–D03 | Stored and reloaded an unbound plan. Checked owner totals, duplicate names, cycles, invalid dates, conflicting saves, failed persistence and four concurrent writers. | No live team synchronization. The user marks dependencies complete. |
| D04 | A moved local base rejected the entire transaction. Valid creation left the remote untouched. Separate publishing rejected an existing divergent remote branch. | Publishing uses atomic push. Servers without atomic support can reject it. |
| D05 | Simulated GitHub creation, collisions, moved bases and lost responses. | No authenticated remote writes. Check the remote before retrying an uncertain result. |
| D06 | Portable round trip preserved assignment and dependencies and removed project binding. Unknown fields rejected. | Tested within one machine. Free-text content is user supplied. |
| C01 | Actual Git conflicts during merge, rebase and stash pop, abort recovery, rejected push, staging, restore, amend, tag, cherry-pick, revert, reset, stash apply/drop and shared worktree locking. | Native terminal sessions bypass application previews. |
| C02 | Mode persistence, PTY version output and command form audit passed. All 185 installed entries had flags or specific guidance. | A catalog check cannot establish execution correctness for all options, third-party tools, native editors, aliases or protocols. Some helpers have guidance and argument fields only. |
| H01, H02 | Anonymous REST read returned eight branches from git/git. Mocked quota, auth and network errors, pagination, checks, duplicate PR, moved head or base, blocked and accepted merges. | No installed app login, private clone, real PR, protected branch, organization policy, account switching or live merge was exercised. |
| R01 | Measured large histories and idle desktop behavior below. | Peak process-tree memory during large reads and representative production workloads remain unverified. |
| U01 | WebView smoke test covered tabs, draft persistence, terminal library loading, settings, real history, stale selection and service connectivity. | Screenshot parity and keyboard traversal of the final canvas require Phase 4. |

Test sources include [local repositories](../tests/local.rs), [operations](../tests/operations.rs), [constraints](../tests/more.rs), [GitHub fixtures](../tests/hosted.rs), [opt-in checks](../tests/coverage.rs) and [WebView smoke](../tests/smoke.js).

## Performance observations

The [scale fixture](../examples/scale.rs) used linear, empty-tree commits. At one million commits it added 1,000 branch refs and 5,000 untracked files. Each cell is one development-mode observation during implementation, excluding rendering. Low-resource mode requested 100 rows and skipped untracked paths. Normal mode requested 250 rows.

| History | Normal without index | Normal indexed | Low without index | Low indexed | Index build |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100,000 | 777 ms | 276 ms | 747 ms | 205 ms | 658 ms |
| 1,000,000 | 4.93 s | 367 ms | 4.97 s | 461 ms | 7.52 s |

The optional **Build commit index** action runs Git's commit-graph writer. Opening a project does not build an index. Smaller pages reduce returned data but did not consistently reduce traversal time. Deep pagination still uses Git skip and rewalks history. No production latency target has been signed off.

The [idle sampler](../scripts/measure-idle.ps1) observed seven processes including WebView2 during a hidden release launch with no repository open. After a 20-second warmup, private memory went from 173.5 to 175 MiB over ten seconds. Summed working sets went from 403 to 415 MiB and can double-count shared pages. CPU increased by 0.078 process-seconds, about 0.8% of one logical core. Transfer counters increased by 135,949 read bytes and 74,062 write bytes. These are observations before the final date parsing fix, not a RAM ceiling.

## Remaining verification and limitations

* Use an explicitly authorized disposable GitHub repository for device sign-in, permitted and denied writes, restrictions and private access. No branch or pull request was created on GitHub during these tests.
* The current remote-only view provides hosted PR counts, branches and review details. Full history and contributor totals require a local repository. Refresh is manual. HTTP requests time out independently of Cancel job, which targets Git subprocesses.
* The workbench uses generic confirmation and Git's native handling for advanced commands. It does not yet provide bespoke conflict resolution, a graphical rebase todo editor, a permanent command audit trail or automatic plan-to-PR reconciliation. Terminal-only mode still exposes the independent plan application workflow.
* Use trusted repositories. Hooks, configured helpers, filters, external commands and shell sessions can execute programs with the current user's permissions. The workbench is not an isolation boundary.
* No app installer, code signing, Linux packaging, macOS build or standalone CLI was attempted in this desktop phase.
