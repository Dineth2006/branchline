# Phase 4 · Desktop interface

The [Windows app](../dist/Branchline.exe) replaces the Phase 3 workbench. See the [run guide](../README.md). The build is unsigned and requires Git and WebView2.

## Reference review

These renders use synthetic data in the application UI. The installed app reads your own projects. No sample repositories are installed.

| Screen | Light | Dark |
| --- | --- | --- |
| Project picker | [Light](phase-4/picker.png) | [Dark](phase-4/picker-dark.png) |
| Repository graph | [Light](phase-4/repo.png) | [Dark](phase-4/repo-dark.png) |
| Planning | [Light](phase-4/plan.png) | [Dark](phase-4/plan-dark.png) |

The UI preserves the dark graph surface, older-to-newer direction, dotted field and summary cards. Git orange identifies actions and selections. Branch colors distinguish lanes. The toolbar adds theme switching, Git and PR access, and an accessible list. Narrow windows stack details below the graph. The graph uses topological spacing, so date labels serve as guides. Dashed proposals can be reviewed and applied separately.

## Verification

* The [visual test](../tests/screens.cjs) passed at 1360 × 900 for both themes and at 740 × 650 for the stacked layout. It exercised comparison switching and draft editing. Run it with Node after building and installing dependencies on a machine with Edge.
* The [native smoke test](../tests/smoke.js) passed in WebView2 with a disposable local Git repository. It exercised zoom and fit, keyboard commit inspection, named owner entry, draft persistence, absence of a Git write on save, confirmed local creation, command forms and mode switching.
* All 24 offline integration tests passed. The two opt-in tests for installed command metadata and public GitHub access were skipped in this run. Rust formatting, Clippy, JavaScript syntax and release compilation passed.
* GitHub writes were covered with simulated responses. Device login and authenticated remote writes still need a controlled test repository. Command catalog coverage does not establish that every extension or interactive option works.

The Phase 4 release SHA-256 is `C52FBEA86002DCB52F7A83A51A17CEF5492A5F5E62E6DE9BFA86E13CA41AA318`. See [Phase 5 verification](./phase-5.md) for subsequent results.
