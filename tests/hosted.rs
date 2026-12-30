use anyhow::{Result, bail};
use branchline::{github::*, plan::Row};
use serde_json::{Value as V, json};
use std::{cell::RefCell, collections::VecDeque};
struct Mock {
    answers: RefCell<VecDeque<V>>,
    calls: RefCell<Vec<(String, String, V)>>,
}
impl Mock {
    fn new(v: Vec<V>) -> Self {
        Self {
            answers: RefCell::new(v.into()),
            calls: Default::default(),
        }
    }
}
impl Api for Mock {
    fn call(&self, m: &str, path: &str, data: V) -> Result<V> {
        self.calls.borrow_mut().push((m.into(), path.into(), data));
        let ans = self
            .answers
            .borrow_mut()
            .pop_front()
            .expect("Unexpected API call");
        if let Some(e) = ans["error"].as_str() {
            bail!("{e}")
        }
        Ok(ans)
    }
}
fn pr() -> V {
    json!({"number":7,"head":{"sha":"abc","ref":"topic","repo":{"full_name":"x/y"}},"base":{"sha":"123","ref":"main"},"state":"open","mergeable_state":"clean","mergeable":true,"draft":false})
}
fn reviewed() -> V {
    json!({"number":7,"sha":"abc","base":"main","baseSha":"123","head":"topic","source":"x/y"})
}
#[test]
fn partial_creation() {
    let ok = json!({"object":{"sha":"abc"}});
    let err = json!({"error":"timeout"});
    let api = Mock::new(vec![
        ok.clone(),
        ok.clone(),
        ok.clone(),
        ok.clone(),
        err.clone(),
        json!({"object":{"sha":"old"}}),
        ok.clone(),
        err.clone(),
        err,
        ok.clone(),
        json!({"error":"collision"}),
        ok,
        json!({"object":{"sha":"moved"}}),
    ]);
    let rows: Vec<_> = (0..5)
        .map(|i| Row {
            id: i.to_string(),
            name: format!("test/{i}"),
            base: "main".into(),
            oid: "abc".into(),
        })
        .collect();
    let r = create(&api, "x/y", &rows).unwrap();
    for (i, v) in [
        "created",
        "conflict",
        "unknown",
        "already present or unconfirmed",
        "blocked",
    ]
    .iter()
    .enumerate()
    {
        assert_eq!(r[i]["result"]["state"], *v)
    }
    assert_eq!(
        api.calls.borrow().iter().filter(|c| c.0 == "POST").count(),
        4
    );
}
#[test]
fn merge_guards() {
    for (key, val) in [
        ("draft", json!(true)),
        ("mergeable", V::Null),
        ("mergeable_state", json!("blocked")),
        ("mergeable_state", json!("unstable")),
        ("state", json!("closed")),
    ] {
        let mut p = pr();
        p[key] = val;
        let api = Mock::new(vec![p]);
        assert!(merge(&api, "x/y", &reviewed(), "merge").is_err());
        assert_eq!(api.calls.borrow().len(), 1)
    }
    for k in ["sha", "baseSha", "base", "source", "head"] {
        let mut r = reviewed();
        r[k] = json!("moved");
        assert!(merge(&Mock::new(vec![pr()]), "x/y", &r, "merge").is_err())
    }
    assert!(
        merge(
            &Mock::new(vec![pr(), json!({"allow_merge_commit":false})]),
            "x/y",
            &reviewed(),
            "merge"
        )
        .is_err()
    )
}
#[test]
fn merge_success_and_rejection() {
    for success in [true, false] {
        let mut after = pr();
        after["merged"] = json!(success);
        let api = Mock::new(vec![
            pr(),
            json!({"allow_squash_merge":true}),
            if success {
                json!({"merged":true})
            } else {
                json!({"error":"403"})
            },
            after,
        ]);
        let r = merge(&api, "x/y", &reviewed(), "squash").unwrap();
        assert_eq!(r["merged"], success);
        assert_eq!(
            api.calls.borrow()[2],
            (
                "PUT".into(),
                "/repos/x/y/pulls/7/merge".into(),
                json!({"sha":"abc","merge_method":"squash"})
            )
        )
    }
}
#[test]
fn create_pr_and_duplicate() {
    let api = Mock::new(vec![json!([]), pr(), json!([pr()])]);
    let q = json!({"title":"Review","head":"x:topic","base":"main"});
    assert_eq!(open_pr(&api, "x/y", &q).unwrap()["number"], 7);
    assert!(open_pr(&api, "x/y", &q).is_err());
    assert_eq!(api.calls.borrow().len(), 3)
}
#[test]
fn hosted_summary() {
    let api = Mock::new(vec![
        json!({"id":1}),
        json!([pr()]),
        json!([{"merged_at":"2026-01-01T00:00:00Z"},{"merged_at":null}]),
    ]);
    let r = overview(&api, "x/y", 0, 2000000000).unwrap();
    assert_eq!(r["open"], 1);
    assert_eq!(r["merged"], 1);
    for msg in ["401", "403", "429", "offline"] {
        assert!(overview(&Mock::new(vec![json!({"error":msg})]), "x/y", 0, 100).is_err())
    }
}
#[test]
fn hosted_inspection() {
    let api = Mock::new(vec![pr(), json!([]), json!({"error":"restricted"})]);
    let p = inspect(&api, "x/y", 7).unwrap();
    assert_eq!(p["checks"]["unavailable"], "restricted");
    let rows: Vec<_> = (0..100)
        .map(|i| json!({"name":i.to_string(),"commit":{"sha":"x"}}))
        .collect();
    let api = Mock::new(vec![json!(rows), json!([])]);
    assert_eq!(branches(&api, "x/y").unwrap().len(), 100);
    assert!(slug("../x").is_err());
    assert!(slug("host/x/y").is_err())
}
