# Branchline

A Windows desktop Git explorer and branch planner. See [Phase 4 screenshots and verification](./resources/phase-4.md).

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

Local Git uses your configured SSH or HTTPS credentials. To connect the GitHub API open **Workspace settings → Sign in → Create token on GitHub**. Select the intended repositories and permissions, then paste the fine-grained token into Branchline's password field and click **Connect account**. Branchline verifies your account and stores the token in Windows Credential Manager. Never send a token in chat.

For device sign-in select **Use a GitHub app instead** and supply the public client ID of a registered app with device flow enabled. Builds and launch environments can also supply `BRANCHLINE_CLIENT_ID`. A process-level `GH_TOKEN` takes precedence over the saved login. Clearing the saved login does not remove environment variables.

See [backend permissions](./resources/backend.md#github-management-without-cloning). Remote Git credentials can differ from the API identity. Drafts, preferences and projects live in `%LOCALAPPDATA%\dev.branchline.desktop\workspace.json`. Forget leaves drafts and repository files intact.

## Development

This workspace includes an isolated Rust toolchain under ignored `.tools`. On a fresh checkout use stable Rust MSVC with rustfmt and Clippy, Visual Studio C++ build tools, Git, WebView2 and Node with npm. No global Rust settings are required by the workspace script.

| PowerShell command | Purpose |
| --- | --- |
| `./scripts/dev.ps1 run` | Run the debug desktop window |
| `./scripts/dev.ps1 check` | JavaScript syntax, Rust formatting and Clippy |
| `./scripts/dev.ps1 test` | Offline integration suite using disposable repositories and mock GitHub responses |
| `./scripts/dev.ps1 all` | Include installed Git form audit and anonymous GitHub reads |
| `./scripts/dev.ps1 smoke` | Hidden WebView smoke test with isolated state |
| `./scripts/dev.ps1 scale` | Build and remove synthetic 100k and 1M histories. Allow time and disk space |
| `./scripts/dev.ps1 build` | Produce target/release/branchline.exe |
| `./scripts/measure-idle.ps1` | Sample the release application and its WebView processes, then close the test instance |

[Phase 3 verification](./resources/phase-3.md) · [UI specification](./resources/ui.md) · [Backend specification](./resources/backend.md) · [Decisions](./resources/phase-2.md)
