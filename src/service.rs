use crate::{
    git,
    github::{self, Api, Github},
    plan::{self, Plan, Row},
    store::{self, Project},
    terminal::Terminal,
};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value as V, json};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};
use uuid::Uuid;

struct Preview {
    token: String,
    project: Project,
    route: String,
    revision: u64,
    plan: String,
    rows: Vec<Row>,
    remote: String,
    destination: String,
    account: V,
}
#[derive(Default)]
pub struct Service {
    pub dir: PathBuf,
    jobs: Mutex<HashMap<String, Arc<AtomicBool>>>,
    terminal: Mutex<Option<Terminal>>,
    preview: Mutex<Option<Preview>>,
    walks: Mutex<HashMap<String, Arc<AtomicBool>>>,
    reviews: Mutex<HashMap<String, V>>,
    cache: Mutex<HashMap<String, V>>,
}
fn s<'a>(v: &'a V, k: &str) -> Result<&'a str> {
    v[k].as_str().with_context(|| format!("Missing {k}"))
}
fn repo(p: &Project) -> Result<&str> {
    p.github.as_deref().context("Connect a GitHub project")
}
fn path(p: &Project) -> Result<&Path> {
    p.path.as_deref().context("Open a local worktree")
}
fn account(api: &dyn Api) -> Result<V> {
    let user = api.call("GET", "/user", V::Null)?;
    ensure!(user["id"].is_number(), "Sign in to GitHub");
    Ok(json!([user["id"], user["login"]]))
}
fn confirm(q: &V) -> Result<()> {
    ensure!(q["confirmed"] == true, "Confirmation required");
    Ok(())
}
fn remote_url(p: &Path, name: &str) -> Result<String> {
    ensure!(!name.starts_with('-'), "Invalid remote");
    let url = git::git(p, &["remote", "get-url", "--push", "--all", name])?;
    ensure!(
        !url.contains('\n') && !(url.contains("://") && url.contains('@')),
        "Use a single remote without embedded credentials"
    );
    Ok(url)
}
fn period(q: &V) -> (i64, i64) {
    let now = chrono::Local::now();
    let start = (now.date_naive() - chrono::Days::new(6))
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_local_timezone(chrono::Local)
        .earliest()
        .map(|x| x.timestamp())
        .unwrap_or(now.timestamp() - 604800);
    (
        q["since"].as_i64().unwrap_or(start),
        q["until"].as_i64().unwrap_or(now.timestamp() + 1),
    )
}
pub fn catalog() -> Result<Vec<String>> {
    Ok(
        git::git(Path::new("."), &["--list-cmds=main,others,alias"])?
            .lines()
            .map(String::from)
            .collect(),
    )
}
pub fn usage(cmd: &str) -> Result<V> {
    ensure!(catalog()?.iter().any(|c| c == cmd), "Unknown Git command");
    let known = git::git(Path::new("."), &["--list-cmds=builtins"])?;
    if !known.lines().any(|c| c == cmd) {
        return Ok(crate::forms::supplement(
            cmd,
            json!({"help":"External command. Specify arguments explicitly.","options":[]}),
        ));
    }
    let result = git::run(Path::new("."), &[cmd, "-h"], &[], false, 65536)?;
    let help = format!("{}{}", String::from_utf8_lossy(&result.data), result.err);
    let prefix = format!("git {cmd} ");
    let subcommands: std::collections::BTreeSet<_> = help
        .lines()
        .filter_map(|line| line.split_once(&prefix)?.1.split_whitespace().next())
        .map(|s| s.trim_matches(['[', ']']))
        .filter(|s| {
            s.starts_with(|c: char| c.is_ascii_lowercase())
                && s.chars().all(|c| c.is_ascii_lowercase() || c == '-')
                && *s != "options"
        })
        .collect();
    let mut options: Vec<_> = help
        .lines()
        .map(str::trim)
        .filter(|l| l.starts_with('-'))
        .filter_map(|l| {
            let flag = l
                .split_whitespace()
                .find(|s| s.starts_with("--"))
                .or_else(|| l.split_whitespace().next())?
                .trim_end_matches(',')
                .replace("[no-]", "");
            let name = flag.split(['=', '[']).next()?;
            if name.len() < 2 {
                return None;
            }
            Some(json!({"flag":name,"label":l}))
        })
        .collect();
    let mut flags = std::collections::BTreeSet::new();
    for line in help.lines().take_while(|l| !l.trim().is_empty()) {
        for s in line.split_whitespace() {
            let token = s.trim_start_matches(['[', '(']).replace("[no-]", "");
            if !token.starts_with("--") {
                continue;
            }
            let name = token.split(['=', ']', ')', ',', '[']).next().unwrap();
            if name.len() > 2
                && name[2..]
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                && flags.insert(name.to_string())
                && !options.iter().any(|o| o["flag"] == name)
            {
                options.push(json!({"flag":name,"label":name}));
            }
        }
    }
    Ok(crate::forms::supplement(
        cmd,
        json!({"help":help,"options":options,"subcommands":subcommands}),
    ))
}
fn prepare(p: &Path, args: &[String]) -> Result<V> {
    let cmd = args.first().context("Choose a command")?;
    let mut preview = json!({"directory":p,"args":args,"branch":git::git(p,&["symbolic-ref","-q","HEAD"]).ok(),"head":git::resolve(p,"HEAD").ok()});
    if cmd == "stash"
        && args
            .iter()
            .any(|s| matches!(s.as_str(), "apply" | "pop" | "drop" | "clear"))
    {
        preview["stashes"] = json!(git::git(p, &["stash", "list", "--format=%gd %H %gs"])?);
    }
    if matches!(
        cmd.as_str(),
        "clean"
            | "restore"
            | "reset"
            | "switch"
            | "checkout"
            | "rebase"
            | "merge"
            | "rm"
            | "revert"
            | "cherry-pick"
    ) {
        preview["localChanges"] = git::status(p, false)?["changes"].clone();
        preview["warning"] = json!(
            "Review the target and working files. Discarded edits or untracked files may be unrecoverable."
        );
    }
    if cmd == "clean" {
        let mut opts = vec!["clean", "--dry-run"];
        opts.extend(args.iter().skip(1).map(String::as_str));
        ensure!(
            !args
                .iter()
                .any(|s| s == "--no-dry-run" || s == "--interactive" || s.starts_with("-i")),
            "Use interactive execution"
        );
        // Append the dry-run flag before path arguments so a supplied option cannot cancel it.
        let split = opts.iter().position(|v| *v == "--").unwrap_or(opts.len());
        opts.insert(split, "--dry-run");
        preview["affected"] = json!(git::git(p, &opts)?);
    }
    Ok(preview)
}
impl Service {
    pub fn has_active_work(&self) -> bool {
        !self.jobs.lock().unwrap().is_empty() || self.terminal.lock().unwrap().is_some()
    }
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            ..Default::default()
        }
    }
    pub fn request(&self, op: &str, q: V) -> Result<V> {
        let id = q["request"]
            .as_str()
            .map(String::from)
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        if op == "cancel" {
            if let Some(job) = self.jobs.lock().unwrap().get(&id) {
                job.store(true, Ordering::Relaxed);
            }
            return Ok(V::Null);
        }
        let flag = Arc::new(AtomicBool::new(false));
        self.jobs.lock().unwrap().insert(id.clone(), flag.clone());
        git::CANCEL.with(|c| c.replace(Some(flag)));
        let result = self.perform(op, q);
        git::CANCEL.with(|c| c.replace(None));
        self.jobs.lock().unwrap().remove(&id);
        result
    }
    fn perform(&self, op: &str, q: V) -> Result<V> {
        let dir = &self.dir;
        match op {
            "state" => return Ok(json!(store::load(dir)?)),
            "localRemotes" => return Ok(json!(github::local_remotes(Path::new(s(&q, "path")?))?)),
            "opened" => {
                return store::update(dir, |data| {
                    let id = s(&q, "project")?;
                    let mut project = data.get(id)?.clone();
                    project.opened = chrono::Utc::now().timestamp();
                    data.projects.retain(|p| p.id != id);
                    data.projects.insert(0, project);
                    Ok(json!(data))
                });
            }
            "authState" => return Ok(json!(github::has_login())),
            "settings" => {
                return store::update(dir, |d| {
                    let mode = s(&q, "mode")?;
                    ensure!(
                        matches!(mode, "hybrid" | "graphical" | "terminal"),
                        "Unknown mode"
                    );
                    d.mode = Some(mode.into());
                    d.low = q["low"] == true;
                    Ok(json!(d))
                });
            }
            "register" | "init" | "clone" => {
                let folder = q["path"].as_str().filter(|x| !x.is_empty()).map(Path::new);
                if q["attach"] == true {
                    let target = repo(store::load(dir)?.get(s(&q, "locate")?)?)?.to_owned();
                    let remotes =
                        github::local_remotes(folder.context("Choose a local repository")?)?;
                    ensure!(
                        remotes.iter().any(|r| r.eq_ignore_ascii_case(&target)),
                        "This checkout has no GitHub remote for {target}. Choose its existing local folder."
                    );
                    ensure!(s(&q, "github")? == target, "GitHub project changed");
                }
                if op != "register" {
                    confirm(&q)?;
                    let dest = folder.context("Choose an empty destination")?;
                    ensure!(
                        dest.is_absolute() && (!dest.exists() || dest.read_dir()?.next().is_none()),
                        "Use an empty absolute destination"
                    );
                    let name = dest.to_str().context("Invalid path")?;
                    let args = if op == "init" {
                        vec!["init", "-b", "main", "--", name]
                    } else {
                        let url = s(&q, "url")?;
                        ensure!(
                            (url.starts_with("https://") && !url.contains('@'))
                                || url.starts_with("git@"),
                            "Use HTTPS without credentials or SSH git@host:path"
                        );
                        vec!["clone", "--", url, name]
                    };
                    git::run(Path::new("."), &args, &[], true, 65536)?.checked()?;
                }
                return store::update(dir, |d| {
                    Ok(json!(
                        d.register(
                            folder,
                            q["github"]
                                .as_str()
                                .filter(|x| !x.is_empty())
                                .map(String::from),
                            q["locate"].as_str()
                        )?
                    ))
                });
            }
            "forget" => {
                confirm(&q)?;
                return store::update(dir, |d| {
                    let id = s(&q, "project")?;
                    let project = d.get(id)?;
                    if q["recycle"] == true {
                        let root = path(project)?;
                        ensure!(
                            Path::new(s(&q, "expectedPath")?) == root,
                            "Repository location changed. Reopen the project list."
                        );
                        ensure!(
                            !d.projects
                                .iter()
                                .filter(|p| p.id != id)
                                .filter_map(|p| p.path.as_ref())
                                .any(|p| p.starts_with(root)),
                            "Another registered checkout is inside this folder. Keep local files instead."
                        );
                        ensure!(
                            self.terminal.lock().unwrap().is_none(),
                            "End the terminal session before moving files."
                        );
                        store::recycle_checkout(root, dir)?;
                    }
                    d.projects.retain(|p| p.id != id);
                    for plan in d
                        .plans
                        .values_mut()
                        .filter(|p| p.project.as_deref() == Some(id))
                    {
                        plan.project = None;
                        plan.revision += 1;
                    }
                    Ok(json!(d))
                });
            }
            "validate" => return serde_json::from_value::<Plan>(q["plan"].clone())?.validate(),
            "save" => {
                return store::update(dir, |d| {
                    Ok(json!(d.save(serde_json::from_value(q["plan"].clone())?)?))
                });
            }
            "import" => return Ok(json!(Plan::import(s(&q, "raw")?)?)),
            "export" => {
                return Ok(json!(
                    serde_json::from_value::<Plan>(q["plan"].clone())?.portable()
                ));
            }
            "catalog" => return Ok(json!(catalog()?)),
            "usage" => return usage(s(&q, "command")?),
            "deviceConfigured" => return Ok(json!(github::configured_id().is_some())),
            "device" | "tokenLogin" => {
                let result = if op == "device" {
                    github::device(q["code"].as_str(), q["clientId"].as_str())?
                } else {
                    github::save_login(s(&q, "token")?)?
                };
                if result["connected"] == true {
                    self.cache.lock().unwrap().clear();
                    self.reviews.lock().unwrap().clear();
                    self.preview.lock().unwrap().take();
                }
                return Ok(result);
            }
            "disconnect" => {
                self.cache.lock().unwrap().clear();
                self.reviews.lock().unwrap().clear();
                github::disconnect()?;
                return Ok(V::Null);
            }
            "terminalIo" => {
                return self
                    .terminal
                    .lock()
                    .unwrap()
                    .as_mut()
                    .context("Terminal closed")?
                    .io(&q);
            }
            "terminalClose" => {
                self.terminal.lock().unwrap().take();
                return Ok(V::Null);
            }
            _ => (),
        }
        let data = store::load(dir)?;
        let id = s(&q, "project")?;
        let project = data.get(id)?;
        let (since, until) = period(&q);
        match op {
            "snapshot" => git::snapshot(path(project)?),
            "status" => git::status(path(project)?, data.low),
            "graph" | "projectPreview" => {
                let p = path(project)?;
                let flag = git::CANCEL.with(|c| c.borrow().clone()).unwrap();
                if let Some(old) = self
                    .walks
                    .lock()
                    .unwrap()
                    .insert(id.to_string(), flag.clone())
                {
                    old.store(true, Ordering::Relaxed)
                }
                let mut query = q.clone();
                if op == "projectPreview" {
                    query = json!({"limit":24})
                } else if data.low && query["limit"].as_u64().unwrap_or(250) > 100 {
                    query["limit"] = json!(100)
                }
                let result = git::graph(p, &query);
                let mut walks = self.walks.lock().unwrap();
                if walks.get(id).is_some_and(|v| Arc::ptr_eq(v, &flag)) {
                    walks.remove(id);
                }
                drop(walks);
                if op == "projectPreview" {
                    let preview = result?;
                    return Ok(
                        json!({"project":id,"history":preview,"opened":project.opened,"github":project.github}),
                    );
                }
                result
            }
            "summary" => git::summary(path(project)?, since, until),
            "inspect" => git::inspect(path(project)?, s(&q, "id")?),
            "compare" => {
                let mut opts = q;
                opts["low"] = json!(data.low);
                git::compare(path(project)?, &opts)
            }
            "terminal" => {
                confirm(&q)?;
                let mut term = self.terminal.lock().unwrap();
                ensure!(term.is_none(), "Close the previous terminal first");
                *term = Some(Terminal::start(path(project)?, &q)?);
                Ok(V::Null)
            }
            "prepare" => {
                let p = path(project)?;
                let args: Vec<String> = serde_json::from_value(q["args"].clone())?;
                prepare(p, &args)
            }
            "execute" | "fetch" | "index" => {
                confirm(&q)?;
                let p = path(project)?;
                let _lock = git::lock(p)?;
                let args: Vec<String> = if op == "index" {
                    vec!["commit-graph".into(), "write".into(), "--reachable".into()]
                } else if op == "fetch" {
                    let name = s(&q, "remote")?;
                    ensure!(
                        git::git(p, &["remote"])?.lines().any(|v| v == name),
                        "Unknown remote"
                    );
                    vec!["fetch".into(), "--".into(), name.into()]
                } else {
                    serde_json::from_value(q["args"].clone())?
                };
                ensure!(
                    !args.is_empty() && !args[0].starts_with('-'),
                    "Specify a Git command"
                );
                if !q["preview"].is_null() {
                    ensure!(
                        prepare(p, &args)? == q["preview"],
                        "Repository or command changed. Review again."
                    )
                }
                if let Some(expected) = q["expectedHead"].as_str() {
                    ensure!(git::resolve(p, "HEAD")? == expected, "HEAD moved")
                }
                if let Some(expected) = q["stashId"].as_str() {
                    ensure!(
                        git::resolve(p, s(&q, "selector")?)? == expected,
                        "Stash moved"
                    )
                }
                let output = git::run(
                    p,
                    &args.iter().map(String::as_str).collect::<Vec<_>>(),
                    &[],
                    true,
                    git::LIMIT,
                )?;
                Ok(
                    json!({"result":output.report(),"snapshot":git::snapshot(p).ok(),"status":git::status(p,data.low).ok()}),
                )
            }
            "preview" => {
                let plan = data
                    .plans
                    .get(s(&q, "planId")?)
                    .context("Save a plan first")?;
                ensure!(
                    plan.project.as_deref() == Some(id),
                    "Bind draft to this project and save first"
                );
                let selected: Vec<String> = serde_json::from_value(q["selected"].clone())?;
                let route = s(&q, "route")?;
                let remote = q["remote"].as_str().unwrap_or("origin");
                let mut user = V::Null;
                let (rows, destination) = match route {
                    "publish" => {
                        ensure!(!selected.is_empty(), "Choose local branches");
                        let p = path(project)?;
                        let mut rows = vec![];
                        for item in &plan.items {
                            if selected.contains(&item.id) {
                                let name = &item.name;
                                let oid = git::resolve(p, &format!("refs/heads/{name}"))?;
                                rows.push(Row {
                                    id: item.id.clone(),
                                    name: name.clone(),
                                    base: name.clone(),
                                    oid,
                                });
                            }
                        }
                        ensure!(rows.len() == selected.len(), "Unknown selection");
                        (rows, remote_url(p, remote)?)
                    }
                    "local" => {
                        let p = path(project)?;
                        (
                            plan::preview(plan, &selected, &git::refs(p)?)?,
                            p.display().to_string(),
                        )
                    }
                    "github" => {
                        let api = Github::connect()?;
                        user = account(&api)?;
                        let slug = repo(project)?;
                        (
                            plan::preview(plan, &selected, &github::branches(&api, slug)?)?,
                            slug.to_string(),
                        )
                    }
                    _ => bail!("Choose local, publish or github"),
                };
                let token = Uuid::new_v4().to_string();
                let result = json!({"token":token,"route":route,"destination":destination,"account":user,"rows":rows});
                *self.preview.lock().unwrap() = Some(Preview {
                    token,
                    project: project.clone(),
                    route: route.into(),
                    revision: plan.revision,
                    plan: plan.id.clone(),
                    rows,
                    remote: remote.into(),
                    destination,
                    account: user,
                });

                Ok(result)
            }
            "apply" => {
                confirm(&q)?;

                let v = self
                    .preview
                    .lock()
                    .unwrap()
                    .take()
                    .context("Preview first")?;
                ensure!(v.token == s(&q, "token")?, "Preview expired");
                ensure!(
                    v.project.id == id
                        && v.project.path == project.path
                        && v.project.github == project.github
                        && data
                            .plans
                            .get(&v.plan)
                            .is_some_and(|p| p.revision == v.revision),
                    "Project or plan changed"
                );
                match v.route.as_str() {
                    "local" => plan::create(path(project)?, &v.rows),
                    "publish" => {
                        let p = path(project)?;
                        ensure!(remote_url(p, &v.remote)? == v.destination, "Remote changed");
                        plan::publish(p, &v.remote, &v.rows)
                    }
                    _ => {
                        let api = Github::connect()?;
                        ensure!(account(&api)? == v.account, "Account changed");
                        github::create(&api, repo(project)?, &v.rows)
                    }
                }
            }
            "overview" | "branches" | "pull" | "openPr" | "mergePr" => {
                let api = Github::connect()?;
                let slug = repo(project)?;
                match op {
                    "overview" => {
                        let user = if api.authenticated() {
                            account(&api)?
                        } else {
                            V::Null
                        };
                        let key = format!("{user}/{slug}/{since}/{}", q["until"]);
                        match github::overview(&api, slug, since, until) {
                            Ok(r) => {
                                let mut cache = self.cache.lock().unwrap();
                                if cache.len() >= 8 {
                                    cache.clear()
                                }
                                cache.insert(key, r.clone());
                                Ok(r)
                            }
                            Err(e) => {
                                let cache = self.cache.lock().unwrap();
                                if let Some(r) = cache.get(&key) {
                                    Ok(json!({"stale":r,"error":e.to_string()}))
                                } else {
                                    Err(e)
                                }
                            }
                        }
                    }
                    "branches" => Ok(json!(github::branches(&api, slug)?)),
                    "pull" => {
                        let n = q["number"].as_u64().context("Choose a pull request")?;
                        let r = github::inspect(&api, slug, n)?;
                        let mut reviews = self.reviews.lock().unwrap();
                        reviews.insert(format!("{id}/{slug}/{n}"), r.clone());
                        Ok(r)
                    }
                    "openPr" => {
                        confirm(&q)?;
                        github::open_pr(&api, slug, &q)
                    }
                    _ => {
                        confirm(&q)?;
                        let n = q["number"].as_u64().context("Choose a pull request")?;
                        let review = self
                            .reviews
                            .lock()
                            .unwrap()
                            .remove(&format!("{id}/{slug}/{n}"))
                            .context("Inspect PR before merging")?;
                        ensure!(review["sha"] == q["sha"], "Review changed");
                        github::merge(&api, slug, &review, s(&q, "method")?)
                    }
                }
            }
            _ => bail!("Unknown operation {op}"),
        }
    }
}
