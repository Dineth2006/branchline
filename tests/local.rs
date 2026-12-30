use branchline::{git, plan::Plan, service::Service, store};
use serde_json::{Value as V, json};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tempfile::TempDir;
struct Fixture {
    _dir: TempDir,
    p: PathBuf,
    svc: Service,
    id: V,
}
fn g(p: &Path, args: &[&str]) -> String {
    git::run(p, args, &[], true, 8_000_000)
        .unwrap()
        .text()
        .unwrap()
}
impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("test repository");
        fs::create_dir(&p).unwrap();
        g(&p, &["init", "-b", "main"]);
        for (k, v) in [
            ("user.name", "Test"),
            ("user.email", "test@example.invalid"),
            ("commit.gpgsign", "false"),
            ("core.autocrlf", "false"),
            ("core.hooksPath", "disabled"),
        ] {
            g(&p, &["config", k, v]);
        }
        fs::write(p.join("a file"), "first\n").unwrap();
        g(&p, &["add", "."]);
        g(&p, &["commit", "-m", "first"]);
        let svc = Service::new(dir.path().join("state"));
        let id = svc.request("register", json!({"path":p})).unwrap()["id"].clone();
        Self {
            _dir: dir,
            p,
            svc,
            id,
        }
    }
    fn git(&self, args: &[&str]) -> String {
        g(&self.p, args)
    }
    fn edit(&self, name: &str) {
        fs::write(self.p.join("a file"), name).unwrap();
        self.git(&["commit", "-am", name]);
    }
    fn call(&self, op: &str, mut q: V) -> V {
        q["project"] = self.id.clone();
        self.svc.request(op, q).unwrap()
    }
    fn draft(&self) -> V {
        self.call("save",json!({"plan":{"project":self.id,"schema":1,"id":"","revision":0,"title":"Launch","items":[{"name":"feature/a","id":"a","base":"main"},{"name":"release","id":"b","base":"main"}]}}))
    }
    fn remote(&self) -> PathBuf {
        let path = self._dir.path().join("remote");
        self.git(&["init", "--bare", path.to_str().unwrap()]);
        self.git(&["remote", "add", "origin", path.to_str().unwrap()]);
        path
    }
    fn conflict(&self) {
        self.git(&["switch", "-c", "side"]);
        self.edit("other");
        self.git(&["switch", "main"]);
        self.edit("ours");
    }
}
#[test]
fn removal_guards() {
    let f = Fixture::new();
    let plan = f.draft();
    let root = f.p.canonicalize().unwrap();
    for q in [
        json!({"project":f.id,"recycle":true,"expectedPath":root}),
        json!({"project":f.id,"recycle":true,"confirmed":true,"expectedPath":"stale"}),
    ] {
        assert!(f.svc.request("forget", q).is_err());
    }
    assert!(f.p.join(".git").exists());
    let data = f.call("forget", json!({"confirmed":true,"recycle":false}));
    assert!(data["projects"].as_array().unwrap().is_empty());
    assert_eq!(
        data["plans"][plan["id"].as_str().unwrap()]["title"],
        "Launch"
    );
    assert!(f.p.join("a file").exists());
}
#[test]
#[ignore = "Moves a disposable fixture to the Windows Recycle Bin"]
fn recycle_fixture() {
    let f = Fixture::new();
    let remote = f.remote();
    let data = f.call(
        "forget",
        json!({"confirmed":true,"recycle":true,"expectedPath":f.p.canonicalize().unwrap()}),
    );
    assert!(data["projects"].as_array().unwrap().is_empty());
    assert!(!f.p.exists());
    assert!(remote.exists());
}
#[test]
fn projects() {
    let f = Fixture::new();
    let moved = f._dir.path().join("moved");
    fs::rename(&f.p, &moved).unwrap();
    let id = f.call("register", json!({"path":moved,"locate":f.id}));
    assert_eq!(id["id"], f.id);
    f.call("register", json!({"path":moved}));
    assert_eq!(
        f.call("state", json!({}))["projects"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    f.call("forget", json!({"confirmed":true}));
    assert!(moved.join(".git").exists())
}
#[test]
fn merge_pages() {
    let f = Fixture::new();
    f.git(&["switch", "-c", "feature"]);
    f.edit("second");
    f.git(&["switch", "main"]);
    f.git(&["merge", "--no-ff", "feature", "-m", "joined"]);
    f.git(&["branch", "alias"]);
    let mut cursor = V::Null;
    let mut rows = vec![];
    loop {
        let v = f.call("graph", json!({"limit":1,"cursor":cursor}));
        rows.push(v["rows"][0].clone());
        cursor = v["cursor"].clone();
        if cursor.is_null() {
            break;
        }
    }
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0]["parentLanes"][1], rows[1]["lane"]);
    assert_eq!(rows[1]["parentLanes"][0], rows[2]["lane"]);
    assert_eq!(rows[0]["parents"].as_array().unwrap().len(), 2);
    assert_eq!(rows[0]["labels"].as_array().unwrap().len(), 2);
    assert_eq!(f.call("inspect", json!({"id":"HEAD"}))["message"], "joined");
    assert_eq!(f.call("compare", json!({}))["files"][0]["added"], 1);
    assert_eq!(
        f.call("compare", json!({"base":"HEAD^2"}))["files"],
        json!([])
    );
    assert!(
        f.call("compare", json!({"file":"a file"}))["patch"]
            .as_str()
            .unwrap()
            .contains("+second")
    );
    assert_eq!(f.call("summary", json!({}))["commits"], 3);
}
#[test]
fn filtered_and_stale() {
    let f = Fixture::new();
    f.git(&["branch", "old"]);
    f.edit("second");
    assert_eq!(
        f.call("graph", json!({"branches":["refs/heads/old"]}))["rows"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let first = f.call("graph", json!({"limit":1}));
    f.edit("third");
    assert!(
        f.svc
            .request("graph", json!({"project":f.id,"cursor":first["cursor"]}))
            .is_err()
    );
    assert_eq!(
        f.call("summary", json!({"since":1,"until":2}))["commits"],
        0
    );
    f.git(&["switch", "--detach"]);
    assert!(f.call("snapshot", json!({}))["branch"].is_null())
}
#[test]
fn root_binary_rename_delete() {
    let f = Fixture::new();
    assert_eq!(f.call("compare", json!({}))["files"][0]["status"], "A");
    f.git(&["mv", "a file", "new"]);
    fs::write(f.p.join("bin"), [0, 1, 0]).unwrap();
    f.git(&["add", "."]);
    f.git(&["commit", "-m", "rename"]);
    let v = f.call("compare", json!({}));
    assert_eq!(v["files"][0]["binary"], true);
    assert_eq!(v["files"][1]["from"], "a file");
    f.git(&["rm", "new"]);
    f.git(&["commit", "-m", "delete"]);
    assert_eq!(f.call("compare", json!({}))["files"][0]["status"], "D")
}
#[test]
fn bounded_and_shallow() {
    let f = Fixture::new();
    let long = "x".repeat(600000);
    fs::write(f.p.join("a file"), long).unwrap();
    f.git(&["commit", "-am", "large"]);
    assert_eq!(
        f.call("compare", json!({"file":"a file"}))["truncated"],
        true
    );
    let dest = f._dir.path().join("shallow");
    f.git(&[
        "clone",
        "--no-local",
        "--depth",
        "1",
        f.p.to_str().unwrap(),
        dest.to_str().unwrap(),
    ]);
    assert!(git::compare(&dest, &json!({})).is_err());
    assert_eq!(git::snapshot(&dest).unwrap()["shallow"], true)
}
#[test]
fn draft_round_trip() {
    let dir = tempfile::tempdir().unwrap();
    let svc = Service::new(dir.path().into());
    let mut draft = json!({"schema":1,"id":"","revision":0,"title":"Roadmap","items":[{"id":"a","name":"a","base":"virtual","owner":"A","date":"2027-01-01"},{"id":"b","name":"b","base":"item:a","owner":"B"},{"id":"c","name":"c","base":"virtual","dependencies":["b"]}]});
    let p = svc.request("save", json!({"plan":draft})).unwrap();
    let v = svc.request("validate", json!({"plan":p})).unwrap();
    assert_eq!(v["assigned"], 2);
    assert_eq!(v["unassigned"], 1);
    assert_eq!(
        svc.request("state", json!({})).unwrap()["plans"][p["id"].as_str().unwrap()],
        p
    );
    let imported = Plan::import(&p.to_string()).unwrap();
    assert_ne!(imported.id, p["id"]);
    assert!(imported.project.is_none());
    assert_eq!(imported.items[2].dependencies, ["b"]);
    draft["items"][0]["base"] = json!("item:c");
    assert!(Plan::import(&draft.to_string()).is_err());
    draft["items"][0]["base"] = json!("virtual");
    draft["items"][1]["name"] = json!("A");
    assert!(Plan::import(&draft.to_string()).is_err());
}
#[test]
fn save_conflict() {
    let f = Fixture::new();
    let p = f.draft();
    f.call("save", json!({"plan":p}));
    assert!(f.svc.request("save", json!({"plan":p})).is_err());
    assert!(store::update(&f.p.join("a file"), |_| Ok(())).is_err());
    assert_eq!(f.git(&["branch", "--format=%(refname:short)"]), "main")
}
#[test]
fn stale_atomic_and_publish() {
    let f = Fixture::new();
    let remote = f.remote();
    let p = f.draft();
    let args = json!({"route":"local","planId":p["id"],"selected":["a","b"]});
    let preview = f.call("preview", args.clone());
    f.edit("moved");
    assert!(
        f.svc
            .request(
                "apply",
                json!({"project":f.id,"confirmed":true,"token":preview["token"]})
            )
            .is_err()
    );
    assert_eq!(git::refs(&f.p).unwrap().len(), 1);
    let pre = f.call("preview", args);
    let apply = json!({"project":f.id,"confirmed":true,"token":pre["token"]});
    f.call("apply", apply.clone());
    assert!(f.svc.request("apply", apply).is_err());
    assert_eq!(git::refs(&f.p).unwrap().len(), 3);
    assert!(git::refs(&remote).unwrap().is_empty());
    let pre = f.call(
        "preview",
        json!({"route":"publish","planId":p["id"],"selected":["a"]}),
    );
    assert_eq!(
        f.call("apply", json!({"confirmed":true,"token":pre["token"]}))["ok"],
        true
    );
    assert_eq!(git::refs(&remote).unwrap().len(), 1);
    f.git(&["branch", "-f", "feature/a", "HEAD^"]);
    let pre = f.call(
        "preview",
        json!({"route":"publish","planId":p["id"],"selected":["a"]}),
    );
    assert_eq!(
        f.call("apply", json!({"confirmed":true,"token":pre["token"]}))["ok"],
        false
    );
}
#[test]
fn conflicts() {
    let f = Fixture::new();
    f.conflict();
    for op in ["merge", "rebase"] {
        let r = f.call("execute", json!({"confirmed":true,"args":[op,"side"]}));
        assert_eq!(r["result"]["ok"], false);
        assert_eq!(r["status"]["changes"][0]["type"], "u");
        assert!(!r["snapshot"]["operations"].as_array().unwrap().is_empty());
        assert_eq!(
            f.call("execute", json!({"confirmed":true,"args":[op,"--abort"]}))["result"]["ok"],
            true
        );
    }
    fs::write(f.p.join("a file"), "stash").unwrap();
    f.git(&["stash", "push"]);
    f.edit("moved");
    let r = f.call("execute", json!({"confirmed":true,"args":["stash","pop"]}));
    assert_eq!(r["result"]["ok"], false);
    assert_eq!(r["status"]["stashes"].as_array().unwrap().len(), 1)
}
#[test]
fn fetch_dirty() {
    let f = Fixture::new();
    f.remote();
    f.git(&["push", "origin", "main"]);
    fs::write(f.p.join("a file"), "dirty").unwrap();
    let old = f.git(&["rev-parse", "HEAD"]);
    assert_eq!(
        f.call("fetch", json!({"confirmed":true,"remote":"origin"}))["result"]["ok"],
        true
    );
    assert_eq!(f.git(&["rev-parse", "HEAD"]), old);
    assert_eq!(fs::read_to_string(f.p.join("a file")).unwrap(), "dirty")
}
#[test]
fn controls() {
    let f = Fixture::new();
    for mode in ["hybrid", "graphical", "terminal"] {
        f.call("settings", json!({"mode":mode,"low":true}));
        assert_eq!(store::load(&f.svc.dir).unwrap().mode.as_deref(), Some(mode))
    }
    assert!(
        f.call("catalog", json!({}))
            .as_array()
            .unwrap()
            .contains(&json!("merge"))
    );
    assert!(
        !f.call("usage", json!({"command":"merge"}))["options"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    f.call("terminal", json!({"args":["version"],"confirmed":true}));
    let mut bytes = vec![];
    for _ in 0..60 {
        let r = f.call(
            "terminalIo",
            if bytes.ends_with(b"\x1b[6n") {
                json!({"input":"\x1b[1;1R"})
            } else {
                json!({})
            },
        );
        bytes.extend(serde_json::from_value::<Vec<u8>>(r["bytes"].clone()).unwrap());
        if String::from_utf8_lossy(&bytes).contains("git version") {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50))
    }
    f.call("terminalClose", json!({}));
    assert!(String::from_utf8_lossy(&bytes).contains("git version"))
}
