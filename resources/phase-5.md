# Phase 5 · Windows desktop verification

30 December 2026 · Base `origin/main` at `b02ed94` after PR #3. Changes tested on `phase-5-verification`.

**Local desktop checks passed. Public release sign-off remains open.** Live GitHub App authentication and writes need a registered app and a controlled repository. The resource measurements below are preliminary. The CLI and Linux distribution belong to the next release.

[Windows executable](../dist/Branchline.exe) SHA-256 `4840379FBED05E3746F35B50F12D5F912EA7D022DEA7D8A71003284D796B973B`. This is a local build. Restart any older running instance to use it.

## Evidence

- All 30 release-profile Rust tests passed, including the three opt-in tests. Public GitHub access returned eight branches for git/git. A disposable checkout exercised Windows Recycle Bin removal.
- Git 2.55.0.windows.5 exposed 185 commands. All 185 received options or command-specific guidance. The audit reads help. It does not execute every command, editor, credential helper, extension or interactive option.
- [Optimized WebView2 smoke test](../tests/smoke.js) passed against a temporary repository. It opened two independent review windows, edited and saved a phased draft, exported PNG, Markdown and JSON, imported the template, verified no Git writes before confirmation, created a local branch and switched controls. The test substitutes temporary file destinations for manual Save As interaction.
- [Edge UI tests](../tests/screens.cjs) passed with mock data at 1360 × 900 and 740 × 650, with detached windows at 530 × 690. Coverage includes light and dark screens, keyboard navigation, plan editing, auto-arrange stability, canceled exports and independent comparisons. These are interaction and overflow checks. The six original PNGs are design references, and later approved interactions differ from them.
- JavaScript syntax, rustfmt, Clippy with warnings denied, release compilation and whitespace checks passed.
- This phase added timestamps for cached and fresh GitHub activity, kept local summary errors separate, enabled explicit retries in low-resource mode and invalidated pending overview responses on disconnect. Regression tests exercise a delayed project preview, range switching and a simulated rate limit followed by a successful retry.

## Acceptance matrix

IDs refer to the [Phase 2 scenarios](./phase-2.md#acceptance-scenarios). Partial means the stated checks passed and the listed boundary still needs evidence.

| IDs | Result | Scope |
| --- | --- | --- |
| P01, P02 | Passed | Moved checkout, registration deduplication, removal preserving files and plans, delayed previous preview |
| G01–G04 | Passed | Shared tips, merge parents, paging, four of twelve branches, date boundaries, root, binary, rename, deletion, patch truncation, shallow and detached states |
| G05 | Partial | Dirty fetch preserved HEAD and work. Hosted failure tested separately. |
| D01–D04 | Passed | Unbound drafts, assignments, cycles, stale previews, failed and concurrent saves, atomic creation and separate publication |
| D05 | Partial | Mocked remote collisions, timeouts and uncertain outcomes. Live remote creation pending. |
| D06 | Partial | JSON round trip with a fresh identity and retained metadata. No second physical machine tested. User-entered notes and titles require review before sharing. |
| C01 | Passed | Local merge and rebase conflicts, aborts, stash conflict retention and rejected push |
| C02 | Partial | Three stored modes, command inventory, terminal and representative Git operations. Uncommon interactive extensions remain unverified. |
| H01, H02 | Partial | Anonymous reads, simulated sign-in, stale results, errors, PR creation, duplicate and merge guards. Real installation, account switching, revocation and protected branch enforcement pending. |
| R01 | Partial | Scale and idle measurements below. Peak resource use during active jobs and separate idle budgets for each mode remain unverified. |
| U01 | Partial | Both themes, narrow screens and keyboard interactions exercised. No pixel-equivalence or full assistive technology audit. |

## Performance

Intel Core Ultra 9 275HX, Windows. Single release-mode runs of the [scale fixture](../examples/scale.rs). The million-commit case adds 1,000 topic branches and 5,000 untracked files. Normal pages return 250 rows and low-resource pages return 100. Low-resource status skips untracked files.

| Commits | Normal graph | Low graph | Indexed normal | Indexed low | Index build |
| --- | --- | --- | --- | --- | --- |
| 100,000 | 725 ms | 721 ms | 241 ms | 261 ms | 0.61 s |
| 1,000,000 | 5.02 s | 5.57 s | 367 ms | 389 ms | 7.20 s |

At one million commits the response shrank from 97,789 to 64,939 bytes. Reduced page size did not speed up traversal. Use **Build commit index** for repeatedly opened large repositories. Unindexed status took 161 ms normally and 132 ms in low-resource mode. The counts were 5,000 and zero respectively because of the untracked-file policy.

The [idle sampler](../scripts/measure-idle.ps1) used a separate WebView2 profile, 20 seconds of warmup and a 10-second sample. Seven processes used 199.0–200.8 MiB private memory and 423.9–435.1 MiB summed working set, which can double-count shared memory. CPU rose by 0.046875 seconds, about 0.47% of one logical core. Transfer counters rose by 3,096 bytes read and 14,377 bytes written. An earlier shared-profile run captured only the host and was excluded.

## Repeat the checks

Use the repository Rust toolchain and Node dependencies described in the [README](../README.md#development). The opt-in tests contact GitHub anonymously and recycle a disposable fixture.

```powershell
./scripts/dev.ps1 check
cargo test --locked --release --tests --no-fail-fast -- --include-ignored --nocapture
node tests/screens.cjs
cargo run --locked --release --example scale
./scripts/dev.ps1 release-smoke
./scripts/dev.ps1 build
$env:WEBVIEW2_USER_DATA_FOLDER = "$PWD\.tools\phase5-webview-$([guid]::NewGuid())"
./scripts/measure-idle.ps1
```

Only distribute the standard build produced after the smoke run. The smoke feature enables test-only commands. No live GitHub branches, PRs or account settings were changed in this verification.
