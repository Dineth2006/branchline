#![cfg(feature = "cli")]
use std::{fs, process::Command};
#[test]
fn terminal_workflow() {
    let tmp = tempfile::tempdir().unwrap();
    let repo = tmp.path();
    let run = |args: &[&str], success: bool| {
        let out = Command::new(env!("CARGO_BIN_EXE_branchline-cli"))
            .arg("-C")
            .arg(repo)
            .args(args)
            .env(
                "GIT_CONFIG_GLOBAL",
                if cfg!(windows) { "NUL" } else { "/dev/null" },
            )
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_AUTHOR_NAME", "Tester")
            .env("GIT_AUTHOR_EMAIL", "test@example.org")
            .env("GIT_COMMITTER_NAME", "Tester")
            .env("GIT_COMMITTER_EMAIL", "test@example.org")
            .output()
            .unwrap();
        assert_eq!(
            out.status.success(),
            success,
            "{args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8(out.stdout).unwrap()
    };
    let ok = |args: &[&str]| run(args, true);
    ok(&["git", "init", "-b", "main"]);
    assert!(ok(&["graph"]).trim().is_empty());
    fs::write(repo.join("a.txt"), "Home\n").unwrap();
    ok(&["git", "add", "a.txt"]);
    ok(&["git", "commit", "-m", "Initial commit"]);
    assert!(ok(&["show", "HEAD"]).contains("a.txt"));
    ok(&[
        "git",
        "commit",
        "--allow-empty",
        "-m",
        "Internal checkpoint",
    ]);
    ok(&["git", "update-ref", "refs/private/snapshot", "HEAD"]);
    ok(&["git", "reset", "--soft", "HEAD~"]);
    assert!(!ok(&["graph"]).contains("Internal checkpoint"));
    ok(&["plan", "draft.json", "new", "Site"]);
    run(&["plan", "draft.json", "new", "Overwrite"], false);
    ok(&["plan", "draft.json", "branch", "frontend", "main", "Sam"]);
    ok(&["plan", "draft.json", "commit", "frontend", "Home page"]);
    ok(&["plan", "draft.json", "commit", "frontend", "Login"]);
    ok(&["plan", "draft.json", "done", "frontend", "1"]);
    ok(&["plan", "draft.json", "merge", "frontend", "main"]);
    let draft = ok(&["plan", "draft.json", "show"]);
    assert!(
        draft.contains("[x] Home page")
            && draft.contains("[ ] Login")
            && draft.contains("merge into main")
    );
    branchline::plan::Plan::import(&fs::read_to_string(repo.join("draft.json")).unwrap()).unwrap();
    ok(&["plan", "draft.json", "preview", "frontend"]);
    run(&["plan", "draft.json", "create", "frontend"], false);
    assert!(!ok(&["git", "branch"]).contains("frontend"));
    ok(&["plan", "draft.json", "create", "frontend", "--confirm"]);
    ok(&["git", "switch", "frontend"]);
    fs::write(repo.join("a.txt"), "Login\n").unwrap();
    ok(&["git", "commit", "-am", "Login"]);
    assert!(ok(&["diff", "main", "frontend", "a.txt"]).contains("+Login"));
    ok(&["git", "switch", "main"]);
    ok(&[
        "git",
        "merge",
        "--no-ff",
        "frontend",
        "-m",
        "Merge frontend",
    ]);
    assert!(ok(&["graph"]).contains("|\\"));
    assert!(ok(&["summary"]).contains("Contributors"));
}
