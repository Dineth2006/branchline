use branchline::{git, service::Service};
use serde_json::json;
#[test]
fn attach_existing_checkout() -> anyhow::Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().join("already here");
    std::fs::create_dir(&root)?;
    let run = |args: &[&str]| git::run(&root, args, &[], true, 4096)?.text();
    run(&["init", "-b", "main"])?;
    let svc = Service::new(tmp.path().join("state"));
    let p = svc.request("register", json!({"github":"me/demo"}))?;
    let attach = json!({"path":root,"locate":p["id"],"github":"me/demo","attach":true});
    run(&[
        "remote",
        "add",
        "fake",
        "https://github.com.example.org/me/demo.git",
    ])?;
    assert_eq!(
        svc.request("localRemotes", json!({"path":root}))?,
        json!([])
    );
    run(&[
        "remote",
        "add",
        "fork",
        "https://user:secret@github.com/team/demo.git",
    ])?;
    assert!(svc.request("register", attach.clone()).is_err());
    run(&["remote", "add", "origin", "git@github.com:me/demo.git"])?;
    run(&[
        "remote",
        "add",
        "upstream",
        "ssh://git@github.com/team/demo.git",
    ])?;
    assert_eq!(
        svc.request("localRemotes", json!({"path":root}))?,
        json!(["me/demo", "team/demo"])
    );
    let linked = svc.request("register", attach)?;
    assert_eq!(linked["id"], p["id"]);
    assert!(linked["path"].is_string());
    assert_eq!(
        svc.request("state", json!({}))?["projects"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert!(run(&["status", "--porcelain"])?.is_empty());
    Ok(())
}
