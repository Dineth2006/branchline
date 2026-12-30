# Branchline desktop interaction specification

Phase 2 · Read with [backend behavior](./backend.md) and [decisions and acceptance tests](./phase-2.md). Items beyond the PNGs are proposed behavior unless confirmed in the decision log.

## Reference screens

| Screen | Light | Dark |
| --- | --- | --- |
| Project picker | [01](<design/01 · Project picker.png>) | [01 dark](<design/01 · Project picker · Dark.png>) |
| Repository view | [02](<design/02 · Repository view.png>) | [02 dark](<design/02 · Repository view · Dark.png>) |
| Planning mode | [03](<design/03 · Planning mode.png>) | [03 dark](<design/03 · Planning mode · Dark.png>) |

All six frames are 1360 × 900. Theme pairs share geometry and controls. Sample organizations, people, dates, counts, hashes and branch names are fixtures. Preserve the layout with real data, including long names and zero counts.

## Shared frame

* The 64 px header has a 32 px rounded branch mark, Branchline, breadcrumb, help and workspace chip. Projects and the back arrow return to the picker. Help opens shortcuts and graph conventions. The chip opens workspace, connection, theme and low-resource preferences. The current project crumb identifies the open project.
* Use warm off-white surfaces and white cards in light mode, deep navy surfaces and slate cards in dark mode. Keep the graph and mini-preview dark in both. Use a bold sans-serif for headings, regular sans-serif for body text and monospace for refs, hashes, dates and compact status labels. Exact font files are unspecified.
* Replace brand blue on the logo, buttons, selected rows, tabs, links, focus rings and information strips with the orange family below. Keep mint, violet, amber and sky as data colors for separate lanes. Live and draft indicators combine text with green and amber dots.
* Reserve 36 px at the bottom for connection or save status on the left and workspace, remote or draft context on the right. Show separate fetch and GitHub API state when they differ. Never display a successful sync on a failed request.

| Proposed role | Foreground on background | Calculated contrast |
| --- | --- | --- |
| Brand mark | Dark #0E1622 on Git orange #F05032 | 5.10:1 |
| Light primary button | White on #B53516 | 6.02:1 |
| Light selected tab | #B53516 on #FDEBE5 | 5.22:1 |
| Dark primary button, including graph toolbar | #0E1622 on #FF8966 | 7.80:1 |
| Dark selected tab | #FF8966 on #42251F | 5.95:1 |

White on unmodified Git orange measures 3.56:1. Reserve that pairing for large decorative elements. Recheck focus, disabled states and actual rendered typography in Phase 4.

## 01 · Project picker

At reference size, start content at x64 with a workspace index, 50 px heading, supporting line and right-aligned **Add repository**. Below, use a 704 px recent list, 28 px gap and 500 px preview. The search field is 42 px tall. Rows are 72 px with 12 px gaps.

| Control | Interaction |
| --- | --- |
| Add repository | Offer open local folder, clone from URL or GitHub, initialize an empty repository, and start a plan without a repository. Keep initialization and cloning explicit. Show destination, progress, cancellation and any remaining files. |
| Search repositories | Filter recent projects by display name, remote slug or path. Arrow keys move selection. Show match count, clear action and no-results state. Avoid a network request per keystroke. |
| Recent row | Single click previews the project. Highlight one row, update ordinal, name, description, miniature graph, branch count and weekly activity. Time means last opened. Preserve selection by project ID when sorting. |
| Row arrow, double click, Enter or Open repository | Open the selected project. A plan without a repository opens directly in Planning mode. Missing folders offer Locate or Forget. Forget removes the entry only. |
| Miniature graph | Show a bounded sample of actual history. No independent editing or navigation. A missing preview gets a loading, empty or unavailable message. |

First launch shows the add options in the empty list. No account is required to work locally. Avoid scanning every repository on startup.

## 02 and 03 · Project frame

Project identity and primary action occupy the band above two mode tabs. At y184 the header ends. At x32, y206 place a 976 × 636 graph with a 16 px gap to a 304 px sidebar. Use 12 px corners, 58 px graph header and 76 px graph footer. Preserve the dotted field, fine guides, curved joins, end labels and bottom legend.

* Drag blank space to pan. Wheel or trackpad scroll pans, Ctrl or Cmd plus wheel zooms around the pointer. Minus and plus step zoom, the percentage resets to 100%, and the four corners fit visible content. Store viewport and selection separately per mode and project.
* Provide keyboard equivalents and a synchronized list for graph navigation. Focus shows the same information as hover. Enter activates, Escape closes the top layer and returns focus. Use larger invisible hit areas around small points. Give overlapping points a chooser.
* Narrow windows move the sidebar into an accessible sheet and allow toolbar wrapping. Stack picker preview under results. Keep the canvas scrollable and leave space for labels. Long refs truncate visually with full value available on focus and copy.

## 02 · Repository view

For projects opened through **Add repository → Connect GitHub**, allow selection of an accessible repository without cloning. Show Refresh instead of Fetch updates, identify the active account and repository, and offer Clone for local operations. Show hosted history coverage and explain unavailable worktree actions.

| Control or display | Interaction |
| --- | --- |
| Fetch updates | Show remote choice when ambiguous. Fetch remote tracking data, refresh history and separately refresh GitHub metadata. Keep the working branch unchanged. Show busy, retry, offline, authentication or no-remote states. |
| Repository view / Planning mode | Switch views without running Git writes. Restore the previous filters and viewport. Protect unsaved drafts when leaving. |
| Branch graph count | Show visible branch names over available names. The example shows four of twelve. Shared commits appear once. |
| Last 7 days | Offer 7 days, 30 days, custom dates and all history. Update axis, caption and summary period together. Show continuation markers at clipped edges. |
| Filter branches | Search and toggle local and remote branches, select all or reset. Keep summary scope explicitly labeled across all branches. Empty results offer clear filters. |
| Graph | Older on left, newer on right. Display all actual parent joins, including merges omitted by the simplified example. Hollow dots represent commits. A filled point and halo identify selection. Keep the lane label distinct from the selected commit. |
| Hover / focus | Show short unique hash and subject as pictured, plus author and time where space permits. Clamp tooltip to canvas and keep prior selection intact. |
| Click / Enter | Pin the selected commit in the sidebar and open full details in a dismissible drawer. Closing it restores the screenshot's compact selected state. Open the drawer again from the card. Default selection is the visible HEAD or latest visible commit. |
| Repository summary | Show unique commits, active branches, current open PRs and contributors. The lower strip shows PRs merged within the period. Explain calculation and freshness on focus. |
| View on GitHub | Open the selected full commit URL on the verified project host. Hide for local-only projects and explain unavailable unpublished commits. |

### Commit details and comparison

The drawer extends the PNG to meet the full-detail requirement. Include full copyable ID, subject, body, author and committer with timestamps and offsets, ordered parents, refs, associated PRs and checks when available. Let the user navigate parents without losing the original graph position.

Show baseline and target above a file list with status and additions/deletions. Select a file for unified or side-by-side diff with line numbers and expandable context. Offer parent choice, arbitrary revisions, merge-base mode and swap endpoints. Label root, binary, renamed, deleted, submodule, oversized and unavailable content explicitly. Keep a copyable path and make truncated results visible.

## 03 · Planning mode

| Control or display | Interaction |
| --- | --- |
| Save draft | Persist the current plan locally. Show dirty, saving, saved or failed state. Leaving with unsaved edits offers Save, Discard or Cancel. Retain edits on failure. |
| Plan title and Draft badge | Open a plan chooser with New, Rename and Duplicate. Keep a separate title, description and optional release target. Draft sandbox stays visible. |
| Base repository / Proposed work | Draw real history with solid lines to the left of the divider. Dashed paths lead to proposed branches on the right. Circled plus endpoints represent proposals. Clicking one selects its card. A blank plan starts with an explicitly virtual base. |
| Add planned branch | Open a form with name, base, owner, target date, description, intended merge target and dependencies. Default the base to a selected ref when unambiguous. Show validation beside each field. |
| Plan summary | Show proposed branch total, assigned and unassigned counts and target release count. Recompute immediately after edits. |
| Planned branch card | Show name, state, description, base, owner and target. Use Unassigned and No target for missing values. Edit branch plan reopens the form. Removal previews dependents and requires resolving their bases. |
| Disclaimer and footer | Keep the warning that drafting leaves Git unchanged. Only say saved locally after successful persistence. Distinguish changes made externally from actions performed by this draft. |

When the base moves, mark the old snapshot and offer review of old and new tips. Do not silently move the plan. Selecting a live point in Planning mode only inspects the base. The proposed side has no actual commit IDs.

## Confirmed extensions to the screens

### Share a plan and create branches

Add Import and Export to the plan menu. Import opens a separate local copy with a binding preview. Named owners are editable labels. Export does not invite owners or send notifications.

Keep **Save draft** independent. **Review branches** opens a preview with selectable rows, source, resolved commit, proposed name, conflicts and destination. Ask for one route per application. Show unavailable routes with a reason and a way to connect or clone.

* **Create locally** creates selected refs in the chosen local repository. Offer **Publish selected** as a separate action with its own remote preview and confirmation.
* **Create on GitHub** shows the account, owner/repository and exact starting commits. Confirm creation directly on the remote. No local checkout or push occurs. Show each result, including failures and unknown outcomes. Offer retry only after checking the remote.

Changing the destination invalidates the preview. Neither path creates a PR automatically. Preserve the plan and show creation evidence beside each item.

### Git interface preference

Offer the choice on first use and under **Settings → Git controls**. Persist it per user and allow changes without restarting.

| Mode | Repository controls |
| --- | --- |
| Hybrid | Branch and commit context menus, actions panel beside Fetch updates and integrated terminal for all commands |
| Graphical | Searchable command catalog with a dedicated form for each Git command, argument and option controls, previews, output and graphical handling of interactive steps |
| Terminal only | Integrated terminal for Git commands. Hide graphical Git execution controls, including Fetch. Retain graph inspection, summaries and planning |

The preference governs Git command execution. Keep plan application and GitHub API workflows accessible in every mode. In terminal-only mode, show the local creation or publication command for explicit execution in the terminal, then verify the resulting refs.

### GitHub management

Open **Pull requests** from the repository toolbar or Open PRs card. Show current remote, filters, head → base, author, checks, reviews, conflicts and merge status. **Create PR** previews the source repository and branch, destination repository and branch, title, body and draft flag. Return the PR link on success.

**Merge** shows the exact reviewed head, base and permitted merge methods. Explain disabled or pending actions, including draft status, permissions, reviews, checks, conflicts and required queues. Require confirmation. A changed head requires renewed review. Refresh the PR, summary and remote graph after success. Keep local worktrees untouched.
