# Phase 2 · Design review and decision log

**Status** — All six PNGs reviewed and all four scope decisions recorded. Phase 3 was subsequently approved. See [verification](./phase-3.md).

| Document | Purpose |
| --- | --- |
| [UI specification](./ui.md) | Original screen links, dimensions, orange palette, interactions, keyboard behavior and missing states |
| [Backend specification](./backend.md) | Data contracts, graph traversal, summaries, plan validation, Git actions and resource controls |
| [Phase 1 research](./phase-1-feasibility.md) | Evidence, official sources and limits of the feasibility tests |

## Confirmed direction

Desktop first, with separate live history and planning modes, commit previews, full structured comparisons, Git command coverage, manager summaries and low resource use. Use Git orange for the brand and primary controls. Preserve both themes. The terminal release and Linux distribution work follow desktop verification, with macOS CLI feasibility to follow.

## Confirmed decisions

These choices extend the screenshots and supersede the initial Phase 1 proposals. Control placement and technical details remain design recommendations.

| Question | User decision | Consequence |
| --- | --- | --- |
| How does a plan go live? | Choose local creation with separate publishing or direct GitHub creation | Preview selected branches and destination each time. Never publish on save. Local creation uses a transaction. GitHub creation reports each result independently. |
| How do teams share work? | Local drafts, named owners and portable JSON import/export | Add import and export to the plan menu. Strip machine paths and credentials, validate schema, preview bindings and import as a copy. Owner labels do not send invitations or grant access. |
| Where are Git commands? | User-selectable hybrid, graphical or terminal-only interface | Hybrid combines context menus, actions and terminal. Graphical provides controls for every Git command. Terminal-only uses the integrated terminal for Git operations. |
| Can managers work without cloning? | Remote management including PR creation and merging | Enable GitHub branches, summaries and PR actions according to repository permissions. Require a local repository for worktree operations. |

## Design interpretations to verify with a prototype

* Click opens a full commit drawer. Dismissing it leaves the selected sidebar card. The PNG shows only the compact state.
* The four-corner icon fits content. Circled plus marks select existing proposals. Add planned branch creates a new proposal.
* The workspace chip opens settings and account selection. It does not by itself imply a hosted collaboration service.
* A blank plan is available before repository creation. A future branch cannot become a real ref until its base resolves to a commit.
* Summary dates track the graph interval. Open PRs are a current snapshot. A target release is an optional plan field.

## Acceptance scenarios

These are planned checks, not completed tests. Phase 3 should exercise the backend through a minimal interface and automated fixtures. Phase 4 adds visual and interaction checks. Phase 5 reruns both with release builds.

| ID | Scenario | Expected evidence |
| --- | --- | --- |
| P01 | First launch offline, register a local repository, reopen, move folder, locate again | No login dependency or duplicate entry. Forget preserves files and plans |
| P02 | Rapidly select two projects while the first preview is slow | Only the last selected project populates the card |
| G01 | Two refs share a tip, a feature diverges and merges, history crosses a page boundary | Unique points, correct labels and every parent edge match Git |
| G02 | Change from all branches to four of twelve and then change dates | Branch filter leaves global totals intact. Date filter updates period totals with shared commits counted once |
| G03 | Hover then open a merge and compare each parent | Hover launches no command. Parent-specific patches match Git. Closing restores selection and zoom |
| G04 | Inspect root, binary, rename, deletion, huge file, shallow boundary and detached HEAD | Correct comparison or explicit limitation with no false empty result |
| G05 | Fetch with uncommitted work while GitHub metadata fails | Working files and local branch remain unchanged. Fetch and API status are independent |
| D01 | Create an unbound plan, add three proposals, assign two, save and reopen | Three planned, two assigned, one unassigned. No repository required |
| D02 | Edit a bound plan, change its base externally, try a duplicate name and a cycle | No draft action changes Git. Validation identifies each issue and preserves user edits |
| D03 | Simulate failed save, concurrent revision and navigation away | No false saved indicator or lost edits |
| D04 | Choose local creation and move a base between preview and confirmation | No partial local creation. A fresh confirmation is required. Successful creation does not push |
| D05 | Apply directly to GitHub without a clone, then simulate a collision and a timeout | No local refs. Show confirmed and uncertain results separately. Reconcile before retry and never overwrite an existing branch |
| D06 | Export a draft and import on another machine | Owners, dates and dependencies survive. No credentials or local paths. Rebinding and applying remain explicit |
| C02 | Switch among all three Git interfaces, restart and try common and uncommon commands | Preference persists. Hybrid exposes both paths. Graphical command inventory has no terminal-only gaps. Terminal-only hides graphical Git actions. Switching does not interrupt active jobs |
| C01 | Run merge conflict, rebase abort, stash pop conflict and failed push | Inspect actual Git state, provide appropriate recovery actions and preserve work |
| H01 | Simulate disconnected, expired, restricted and throttled GitHub access | No invented zeros. Last successful data is timestamped and account-isolated |
| H02 | Create a PR without cloning, then test changed head, denied merge, required checks and allowed merge | Verify exact repository, base, head and method. Never merge unreviewed changes. Refresh actual PR state and summary |
| R01 | Test 100k and 1M commits, wide histories, large dirty trees and idle operation | Record latency, peak and idle memory, CPU, I/O and subprocess count in both resource modes. Agree budgets using measured hardware |
| U01 | Compare all six reference-size screens, then narrow layout and keyboard navigation | Original hierarchy and spacing, orange controls, legible states, accessible graph and no obscured controls |

Track tests as passed, failed, blocked or untested. Report graphical command coverage against the installed Git inventory separately from terminal execution. Flag unsupported extensions and interactive behavior explicitly.
