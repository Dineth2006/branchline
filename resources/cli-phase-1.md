# Branchline CLI preview

Build with stable Rust and Git installed. This target skips Tauri, WebView2, npm and the desktop process. Run these commands from the project root in PowerShell.

```powershell
cargo build --locked --release --no-default-features --features cli --bin branchline-cli
$bl = (Resolve-Path .\target\release\branchline-cli.exe).Path
& $bl
```

The graphical terminal opens by default. Use a Unicode terminal with color and mouse reporting, ideally at least 80 columns wide. Below 72 columns Tab switches between full-width branches and graph. Press **?** for help and **q** to exit.

## Interactive controls

| Control | Action |
| --- | --- |
| Click a node, scroll, or use arrows | Select a commit and update the lower panel |
| Tab, then Enter | Jump to a branch tip. A dimmed branch loads its own history |
| Enter | Open commit details and file changes |
| d | Compare with the first parent. Use left and right to pan long lines |
| m / r in history | Double the history limit from 100 up to 5,000 / reset the view |
| g | Fetch open PRs from the first GitHub remote, preferring origin |
| s | Set a JSON draft path for this session |
| p | Switch between history and planning |
| Esc | Close the current dialog or exit the dashboard |

The history graph uses the desktop backend's parent links. Colors indicate lanes. Branches pointing at the same commit share a point. The terminal waits for input between redraws.

## Interactive planning

Press **p**, then **b** to name a new branch from the selected lane. Press **c** to add a commit title. Space toggles its completion. Drag a commit horizontally to adjust spacing. Use **m** and enter a target branch, or drag a point onto a different branch line, to plan a merge. These edits save immediately to `branchline-plan.json` in the repository's common Git directory by default. Use **s** to open a different file, including a copy of a desktop export.

To create the selected branch locally, press **a**, check the base and commit, then type **CREATE**. This verifies the base before writing. It does not push, switch branches, create commits or open a PR.

## Scriptable commands

Prefix any command with `-C DIRECTORY` to work in another checkout. Relative draft paths resolve inside that directory. Redirected output defaults to plain text history.

```powershell
& $bl graph 30
& $bl summary 14
& $bl show HEAD
& $bl diff HEAD~1 HEAD
& $bl diff HEAD~1 HEAD README.md
& $bl git status --short
```

The git command passes arguments and terminal input directly to installed Git. It runs immediately with normal Git permissions, including for writes, pushes and destructive commands.

## Plan a release

Use a new JSON file or a copy of a desktop plan export. Replace main with your actual base branch. The draft lives outside the desktop workspace until imported.

```powershell
& $bl plan site.json new "Website"
& $bl plan site.json commit main "Initial setup"
& $bl plan site.json branch frontend main Sam 1
& $bl plan site.json branch backend main Jo 1
& $bl plan site.json commit frontend "Home page"
& $bl plan site.json commit frontend Login
& $bl plan site.json done frontend 1
& $bl plan site.json merge frontend main
& $bl plan site.json merge backend main
& $bl plan site.json branch reporting main Sam 2
& $bl plan site.json show
& $bl plan site.json preview frontend backend
```

Only run `& $bl plan site.json create frontend backend --confirm` when ready to create local refs. The command resolves the bases again at execution. Review again if the checkout changed. No checkout, push, commit, PR or merge occurs. Wait for earlier work to land before creating later phases. Desktop import resets completion flags, so keep the original JSON for progress tracking.

## Verification and scope

```powershell
cargo test --locked --no-default-features --features cli --bin branchline-cli --test cli
```

Windows checks cover terminal resizing, mouse gestures, draft persistence, patch alignment, empty repositories, internal refs, root commits, draft validation and import, confirmed creation and merges. The PR panel is read-only. Live GitHub verification, performance measurements on large histories, and Linux and macOS packaging remain open.
