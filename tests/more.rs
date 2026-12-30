use branchline::{
    git,
    plan::{Plan, preview},
    service::{Service, usage},
};
use serde_json::json;
use std::fs;

#[test]
fn blank_and_guarded_execution() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    let p = dir.path().join("new");
    let svc = Service::new(dir.path().join("data"));
    let project = svc.request("init", json!({"path":p,"confirmed":true}))?["id"].clone();
    assert_eq!(git::graph(&p, &json!({}))?["rows"], json!([]));
    assert_eq!(git::summary(&p, 0, 2000000000)?["commits"], 0);
    assert!(git::snapshot(&p)?["head"].is_null());
    assert!(
        svc.request("init", json!({"path":p,"confirmed":true}))
            .is_err()
    );
    let args = json!(["clean", "-fd"]);
    fs::write(p.join("file"), b"one")?;
    let preview = svc.request("prepare", json!({"project":project,"args":args}))?;
    assert!(preview["affected"].as_str().unwrap().contains("file"));
    assert!(p.join("file").exists());
    fs::write(p.join("second"), b"two")?;
    assert!(
        svc.request(
            "execute",
            json!({"project":project,"args":args,"preview":preview,"confirmed":true})
        )
        .is_err()
    );
    assert!(p.join("file").exists() && p.join("second").exists());
    assert!(
        svc.request("execute", json!({"project":project,"args":["status"]}))
            .is_err()
    );
    assert!(svc.request("clone",json!({"path":dir.path().join("x"),"url":"https://name:pw@github.com/x/y","confirmed":true})).is_err());
    Ok(())
}
#[test]
fn constraints_and_import() -> anyhow::Result<()> {
    let mut json = json!({"title":"Plan","schema":1,"revision":1,"id":"p","project":"local","items":[{"id":"a","name":"topic","base":"main","completed":true},{"id":"b","name":"future","base":"main","dependencies":["a"]}]});
    let imported = Plan::import(&json.to_string())?;
    assert!(!imported.items[0].completed);
    assert_eq!(imported.items[0].phase, 1);
    let mut phases = json.clone();
    phases["items"][0]["mergeTarget"] = json!("main");
    phases["items"][1]["phase"] = json!(2);
    assert_eq!(Plan::import(&phases.to_string())?.items[1].phase, 2);
    phases["items"][1]["phase"] = json!(0);
    assert!(Plan::import(&phases.to_string()).is_err());
    phases["items"][1]["phase"] = json!(1);
    phases["items"][0]["mergeTarget"] = json!("future");
    phases["items"][1]["mergeTarget"] = json!("topic");
    assert!(Plan::import(&phases.to_string()).is_err());
    json["canvas"] = json!({"item:a":{"position":[-30,52],"fork":[95,215,-104],"landing":600,"commits":[{"title":"Homepage","done":true,"x":320}]}});
    let portable = Plan::import(&json.to_string())?;
    assert_eq!(portable.canvas["item:a"].position, Some([-30., 52.]));
    assert_eq!(portable.canvas["item:a"].fork, Some([95., 215., -104.]));
    assert_eq!(portable.canvas["item:a"].landing, Some(600.));
    assert_eq!(portable.canvas["item:a"].commits[0].x, Some(320.));
    assert!(!portable.canvas["item:a"].commits[0].done);
    let mut invalid = json.clone();
    invalid["canvas"]["item:a"]["commits"][0]["title"] = json!(" ");
    assert!(Plan::import(&invalid.to_string()).is_err());
    let refs = [("refs/heads/main".into(), "a".repeat(40))]
        .into_iter()
        .collect();
    assert!(preview(&imported, &["b".into()], &refs).is_err());
    let approved = serde_json::from_value::<Plan>(json.clone())?;
    assert!(preview(&approved, &["b".into()], &refs).is_ok());
    for (k, v) in [
        ("name", "topic/sub"),
        ("name", "a..b"),
        ("base", "item:missing"),
        ("date", "2026-02-30"),
        ("name", "--force"),
        ("name", "first\nsecond"),
    ] {
        let mut bad = json.clone();
        bad["items"][1][k] = json!(v);
        assert!(Plan::import(&bad.to_string()).is_err(), "{k}={v}")
    }
    json["token"] = json!("not allowed");
    assert!(Plan::import(&json.to_string()).is_err());
    Ok(())
}
#[test]
fn command_options() -> anyhow::Result<()> {
    let form = usage("stash")?;
    assert!(
        form["subcommands"]
            .as_array()
            .unwrap()
            .contains(&json!("pop"))
    );
    assert!(
        form["options"]
            .as_array()
            .unwrap()
            .iter()
            .any(|o| o["flag"] == "--index")
    );
    assert!(usage("version && invalid").is_err());
    Ok(())
}
#[test]
fn competing_saves() -> anyhow::Result<()> {
    let temp = tempfile::tempdir()?;
    let service = Service::new(temp.path().into());
    let p = service.request(
        "save",
        json!({"plan":{"id":"","revision":0,"schema":1,"title":"Concurrent","items":[]}}),
    )?;
    let results = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..4)
            .map(|_| scope.spawn(|| service.request("save", json!({"plan":p}))))
            .collect();
        workers
            .into_iter()
            .map(|w| w.join().unwrap())
            .filter(Result::is_ok)
            .count()
    });
    assert_eq!(results, 1);
    Ok(())
}
