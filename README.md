# Branchline

Branchline helps you explore Git history and plan branches before work begins. Open an existing checkout, inspect a commit, or sketch a release with your team. Local work requires no GitHub account.

Alongside the Windows desktop app, try the [standalone terminal dashboard](resources/cli-phase-1.md). See the [Linux packages and macOS CLI build guide](resources/cli-phase-2.md) for preview installation and testing.

## Explore a repository

![Repository view with a color key for four branches, commit details and weekly activity](./resources/screenshots/repo-dark.png)

Hover over the **branch count** or focus it with Tab to see the color key. Hover over a name or use the arrow keys to highlight its path. Click a name or press Enter to select its latest loaded tip. Escape closes the key. Filtered branches and tips outside the loaded history are marked in the list.

Each point is a commit. Follow the lines from left to right to trace parent relationships. The default range is **All history**, loaded in pages. Hover for a summary, click to update the sidebar, then choose **View commit details** for comparisons. Screenshots use sample data.

Use **Open in new window** beside **×** to detach a comparison. Select another commit in the graph and repeat to compare them side by side. Each window keeps its own revisions, selected file and diff layout. Drag the title bars or use **Win + ←** and **Win + →** to snap the windows into place. **Expand to popup** still gives you a larger view inside Branchline.

### Why three branches can show six references

![Three lanes for main, fix-v1 and fix-v2 with a merge back to origin/fix-v1](./resources/screenshots/three-branches.png)

Here, `main`, `fix-v1` and `fix-v2` occupy separate rows. Git can also keep a local record of each branch on `origin`, so the filter counts six references. A **+1** means another name points to the same commit. Hover to see both names. Local `fix-v1` and `origin/fix-v1` point to different commits, so both are marked.

Branchline starts at visible branch tips and follows first parents to assign lanes. This is a visual guide. Git records parent links and current branch tips, so the original branch creation point cannot always be inferred. Shared commits appear once.

## Plan before creating branches

![A frontend branch with home-page and login commits merging back into main](./resources/screenshots/drag-merge.png)

Planning opens on a horizontal `main` or `master` line. Hover over it to preview a point. Click an empty base line to create **Initial commit**. If the base already has history, click to name a planned commit.

1. Drag a point above or below the line, release and name the new branch `frontend`.
2. Click twice along the new line, naming the two points `home-page` and `login`.
3. Drag the last point near the main line and release to plan a PR merge. Drag the resulting diamond into empty space to branch from the merged result.

### Optional card view

![Arrange the same plan as cards](./resources/screenshots/plan.png)

Drag a branch card to move it. Drag its **+** socket onto empty space and choose **New branch** to fork from it. Drop the connection onto an existing planned branch to review a change of base. Drag the background to pan, scroll to zoom and use **Fit graph** to see the whole plan.

For example, branch twice from `main` to plan `frontend` and `backend`. Choose **Planned commit** on `frontend` and enter **Homepage**. Check it off when finished or click its title to edit it. These milestones track progress manually. Saving the draft preserves positions and progress locally. Reviewing and creating branches never creates the planned commits.

### Arrange and share graphs

**Auto-arrange** in the planning toolbar spaces out commits, forks and merges, resets card positions and fits the draft to the canvas. Choose **Save draft** to keep the layout.

Use the download icon beside the graph controls to save a local file. Planning exports include unsaved edits. See the [sample release plan](./resources/screenshots/timeline-export.png) and [sample repository history](./resources/screenshots/history-export.png) for examples of the PNG output.

| Purpose | Export | Contents |
| --- | --- | --- |
| Proposals and presentations | Planning → Graph image (.png) | The full timeline with phases, branches, planned commits and merges. Branchline arranges a copy for the image and leaves your draft alone. |
| AI handoff | Planning → AI brief (.md) | Named branches, dependencies, notes, owners, dates, progress, PR targets and a timeline. |
| Reuse a plan | Planning → Branchline template (.json) | Import as a fresh draft with the repository link and completion flags cleared. |
| Project reports | Repository view → Export branch graph (.png) | All loaded commits with the current branch and date filters. Use **Load older** before exporting if you need more history. |

For an AI handoff, review the brief for private notes and names, then attach it to your assistant with a request such as “Read the plan, identify blockers and suggest the next unfinished task in phase 1.” Branchline does not upload the file.

### Plan a release in phases

![Phase 1 merges frontend and backend into main, then Phase 2 branches payments from the combined result](./resources/screenshots/timeline.png)

1. Set the phase and planned PR target for each branch. New branches stay open until you plan a merge. You can also drag a planned branch’s **+** back to a live base in **Cards**.
2. Choose **Graph** to see the whole draft. Circles mark branches and commits. Diamonds mark planned merges. Click a commit to edit it or a diamond to adjust the PR target.
3. Choose **Start phase 2** to add the first branch after the phase 1 merges. **Add branch** adds another branch to the latest phase. Switch back to **Cards** to rearrange the same draft.

The timeline models future merges. It never opens or merges a real PR. Branch creation uses actual Git refs, so wait for earlier PRs to land and update your checkout before creating the next phase locally.

<details>
<summary>Browse repository actions with Ctrl + K</summary>

![Searchable Git actions grouped by task](./resources/screenshots/actions.png)

</details>

## What changes when you connect GitHub?

| Capability | Without sign-in | With sign-in |
| --- | --- | --- |
| Explore local history, compare files, plan and export drafts | Yes | Yes |
| Clone, fetch, pull and push | Uses existing Git credentials | Uses existing Git credentials |
| Browse public GitHub summaries and branches | Yes | Yes |
| Browse private GitHub projects without cloning | No | With repository access |
| Create branches directly on GitHub, open or merge PRs | No | With write permissions and subject to branch rules |

## Open the desktop app

Launch [Branchline.exe](./dist/Branchline.exe). This unsigned local build requires Git on PATH and Microsoft WebView2. Only open trusted projects. The app can make real Git and GitHub changes.

1. Choose **Add repository → Add existing repository** to open a checkout already on your computer. Branchline detects GitHub fetch remotes and prefers origin. Review the detected owner/repository before adding it. For a project already connected through GitHub, choose **Locate local repository** to attach a matching checkout without cloning.
2. Open the workspace chip to set Hybrid, Graphical or Terminal only controls, choose a theme and enable low-resource mode.
3. In **Repository view**, filter branches or change the date range. Drag to pan, use Ctrl + wheel to zoom and select the corner icon to fit the graph. Focus the canvas and use arrows and Enter for keyboard navigation. Select a commit to inspect its parents, compare revisions and open unified or side-by-side patches.
4. In **Planning mode**, add a branch, choose a base and optionally set its owner, date, dependencies and pinned commit. Use the plan title menu to bind a project, edit details, duplicate, import or export. A future base must be resolved before creation. Mark dependencies complete explicitly.
5. **Save draft** stores work locally. Choose **Review branches** in the plan menu to create local refs, publish existing local branches or create branches directly on GitHub. Each route requires a fresh preview. Imported copies clear project bindings and completion confirmations. Review free-text notes before sharing.
6. Open **Repository actions** with the three-dot menu or **Ctrl + K**. Browse by task or search across groups using terms like `checkout` or `stash pop`. Use ↑ and ↓ to select a result and Enter to open it. For local projects in graphical or hybrid mode, **All commands** searches installed Git commands and opens their advanced options. Review the command and confirm before running it. Native terminal and interactive sessions run with your user permissions and bypass graphical previews.
7. Use the pull request icon to inspect, create and merge PRs for linked projects. GitHub writes can change a repository without a local clone.

## Remove a repository

Choose the trash icon in Recent repositories. **Keep files on this computer** is selected by default. Confirm to remove only the listing. Saved plans stay available for rebinding, and the GitHub repository is untouched.

For a standalone checkout you can instead choose **Move entire repository to the Recycle Bin**. Review the full path in the second confirmation. This includes local history and untracked files. Branchline refuses to recycle linked worktrees, folders containing another registered checkout and the folder containing the running app. A GitHub-only listing has no file removal option.

## Authentication and storage

Open **Workspace settings → Sign in**. Builds configured with a GitHub App offer **Continue with GitHub**. Enter the one-time code in the browser and authorize the app. Private repositories must also be available to the app installation. Branchline renews expiring device sessions on access when GitHub supplies a refresh token.

The public Branchline GitHub App is pending registration. Until then, choose **Advanced authentication → Read only** or **Manage branches and PRs**. GitHub opens with [permissions prefilled](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens). Review them, select your repositories, generate the token and paste it into Branchline. Personal tokens must be replaced manually when they expire.

Credentials are verified with GitHub and saved in Windows Credential Manager. A process-level `GH_TOKEN` takes precedence over saved credentials. Clearing the saved login does not remove environment variables. Keep tokens and one-time codes private.

### GitHub roadmap

- After the planned development phases, register the Branchline GitHub App, enable device flow and configure the public `BRANCHLINE_CLIENT_ID` for releases. Verify installation, sign-in, [session renewal](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens) and revocation against GitHub before distribution.
- Proposed additions include an accessible repository picker, an issue and review dashboard, PR and CI indicators on the graph, collaborator assignments, project health reports and notifications.

See [backend permissions](./resources/backend.md#github-management-without-cloning). Remote Git credentials can differ from the API identity. Drafts, preferences and projects live in `%LOCALAPPDATA%\dev.branchline.desktop\workspace.json`. Forget leaves drafts and repository files intact.

## Windows installation and updates

Starting with v0.1.1, download the Windows x64 setup executable from [Releases](https://github.com/Dineth2006/branchline/releases). If you use the original portable v0.1.0, close it and run setup once. Launch the installed copy from Start afterwards. The old portable executable stays in place. Both copies use the same local workspace.

Setup defaults to `%LOCALAPPDATA%\Programs\Branchline`. Use **Browse** to select a parent folder or type the exact path of a new or empty folder. Check the displayed path before clicking **Install**. Git for Windows and WebView2 are required.

![Branchline Windows installation options](./resources/screenshots/setup-Options.png)

In v0.1.3 you can choose Start menu and desktop shortcuts independently. If setup cannot write to the folder, select **Change folder** or correct the problem and choose **Retry**. On the last screen, clear **Launch Branchline when setup closes** to finish without opening the app.

Updates reuse the installed location. To move Branchline, uninstall it through Windows Settings → Apps → Installed apps and run setup again. This leaves your repositories, workspace and saved credentials alone. Disconnect first if you want to clear saved credentials.

Branchline checks GitHub for a newer stable release on startup. **Update now** downloads the installer, verifies it against a signed manifest and restarts the app. **Remind me later** defers startup prompts for 24 hours. Use **Workspace settings → Check for updates** at any time, or disable automatic checks and save settings. Save drafts and close terminals and comparison windows before installing.

Update verification uses a Branchline signing key. The installer currently lacks a Windows Authenticode certificate, so Windows may show an unknown publisher warning. See the [release guide](./resources/windows-release.md) for how to sign and publish updates.

## Development

See the [Phase 5 verification report](./resources/phase-5.md) for Windows test results, performance measurements and remaining release checks.

This workspace includes an isolated Rust toolchain under ignored `.tools`. On a fresh checkout use stable Rust MSVC with rustfmt and Clippy, Visual Studio C++ build tools, Git, WebView2 and Node with npm. No global Rust settings are required by the workspace script.

| PowerShell command | Purpose |
| --- | --- |
| `./scripts/dev.ps1 run` | Run the debug desktop window |
| `./scripts/dev.ps1 check` | JavaScript syntax, Rust formatting and Clippy |
| `./scripts/dev.ps1 test` | Offline integration suite using disposable repositories and mock GitHub responses |
| `./scripts/dev.ps1 all` | Include installed Git form audit and anonymous GitHub reads |
| `./scripts/dev.ps1 smoke` | Hidden WebView smoke test with isolated state |
| `./scripts/dev.ps1 release-smoke` | Optimized desktop smoke test. Run `build` afterwards to replace the instrumented executable before distribution. |
| `./scripts/dev.ps1 scale` | Build and remove synthetic 100k and 1M histories. Allow time and disk space |
| `./scripts/dev.ps1 build` | Produce target/release/branchline.exe |
| `./scripts/installer.ps1` | Build and test the per-user Windows installer |
| `./scripts/installer.ps1 -Sign` | Build setup and verify its signed update manifest on the signing account |
| `./scripts/measure-idle.ps1` | Sample the release application and its WebView processes, then close the test instance |

[Phase 3 verification](./resources/phase-3.md) · [UI specification](./resources/ui.md) · [Backend specification](./resources/backend.md) · [Decisions](./resources/phase-2.md)
