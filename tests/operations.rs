use anyhow::{Result, ensure};
use branchline::{git, service::Service};
use serde_json::{Value as V, json};
use std::{fs, path::Path};

fn git_in(p: &Path, args: &[&str]) -> Result<String> {
    git::run(p, args, &[], true, git::LIMIT)?.text()
}
fn fixture(p: &Path) -> Result<()> {
    git_in(p, &["init", "-b", "main"])?;
    for (k, v) in [
        ("user.name", "Branchline Tests"),
        ("user.email", "fixture@example.invalid"),
        ("commit.gpgsign", "false"),
        ("tag.gpgsign", "false"),
        ("core.hooksPath", "disabled"),
    ] {
        git_in(p, &["config", k, v])?;
    }
    git_in(p, &["commit", "--allow-empty", "-m", "root"])?;
    Ok(())
}
#[test]
fn real_git_operations() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let p = dir.path();
    fixture(p)?;
    let state = tempfile::tempdir()?;
    let svc = Service::new(state.path().into());
    let id = svc.request("register", json!({"path":p}))?["id"].clone();
    let execute = |args: &[&str]| -> Result<V> {
        let prev = svc.request("prepare", json!({"project":id,"args":args}))?;
        let response = svc.request(
            "execute",
            json!({"project":id,"args":args,"confirmed":true,"preview":prev}),
        )?;
        ensure!(response["result"]["ok"] == true, "{response}");
        Ok(response)
    };
    execute(&["switch", "-c", "task"])?;
    fs::write(p.join("hello world"), "data")?;
    execute(&["add", "--", "hello world"])?;
    execute(&["restore", "--staged", "--", "hello world"])?;
    execute(&["add", "--", "hello world"])?;
    execute(&["commit", "-m", "task"])?;
    execute(&["commit", "--amend", "-m", "amended"])?;
    let sha = git::resolve(p, "HEAD")?;
    execute(&["tag", "-a", "v1", "-m", "test"])?;
    execute(&["switch", "main"])?;
    execute(&["cherry-pick", &sha])?;
    assert!(p.join("hello world").exists());
    execute(&["revert", "--no-edit", "HEAD"])?;
    assert!(!p.join("hello world").exists());
    execute(&["reset", "--soft", "HEAD^"])?;
    let v = execute(&["status"])?;
    assert_eq!(v["status"]["changes"][0]["xy"], "D.");
    execute(&["restore", "--staged", "--worktree", "--", "hello world"])?;
    fs::write(p.join("hello world"), "edited")?;
    execute(&["stash", "push", "-m", "park"])?;
    execute(&["stash", "apply"])?;
    execute(&["stash", "drop"])?;
    assert_eq!(fs::read_to_string(p.join("hello world"))?, "edited");
    Ok(())
}
#[test]
fn octopus_worktrees_and_packed_refs() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let p = dir.path();
    fixture(p)?;
    for name in ["one", "two", "three"] {
        git_in(p, &["switch", "-c", name, "main"])?;
        fs::write(p.join(name), name)?;
        git_in(p, &["add", name])?;
        git_in(p, &["commit", "-m", name])?;
    }
    git_in(p, &["switch", "main"])?;
    git_in(
        p,
        &["merge", "--no-ff", "-m", "join", "one", "two", "three"],
    )?;
    git_in(p, &["pack-refs", "--all"])?;
    let before = git::graph(p, &json!({}))?;
    assert_eq!(before["rows"][0]["parents"].as_array().unwrap().len(), 4);
    assert_eq!(before["rows"][0]["parentLanes"], json!([0, 1, 2, 3]));
    git_in(p, &["commit-graph", "write", "--reachable"])?;
    assert_eq!(before, git::graph(p, &json!({}))?);
    let tmp = tempfile::tempdir()?;
    let other = tmp.path().join("other");
    git_in(p, &["worktree", "add", other.to_str().unwrap(), "one"])?;
    let lock = git::lock(p)?;
    assert!(git::lock(&other).is_err());
    drop(lock);
    assert!(git::lock(&other).is_ok());
    Ok(())
}
#[test]
fn branch_filters_keep_totals() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let p = dir.path();
    fixture(p)?;
    for i in 1..12 {
        git_in(p, &["branch", &format!("lane{i}")])?;
    }
    let selected: Vec<_> = (1..5).map(|i| format!("refs/heads/lane{i}")).collect();
    let r = git::graph(p, &json!({"branches":selected}))?;
    assert_eq!(r["rows"].as_array().unwrap().len(), 1);
    let tip = git_in(p, &["log", "-1", "--format=%ct"])?.parse::<i64>()?;
    assert_eq!(git::summary(p, 0, tip)?["commits"], 0);
    assert_eq!(git::summary(p, tip, tip + 1)?["commits"], 1);
    assert_eq!(
        git::graph(p, &json!({"since":0,"until":tip}))?["rows"],
        json!([])
    );
    let s = git::summary(p, 0, 2_100_000_000)?;
    assert_eq!(s["branches"], 12);
    assert_eq!(s["active"], 12);
    assert_eq!(s["commits"], 1);
    assert_eq!(s["contributors"], 1);
    Ok(())
}
