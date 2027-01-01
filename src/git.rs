use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value as V, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

pub const LIMIT: usize = 8 * 1024 * 1024;
pub type Refs = BTreeMap<String, String>;
static LOCKS: OnceLock<Mutex<BTreeSet<PathBuf>>> = OnceLock::new();
pub struct WriteLock(PathBuf);
impl Drop for WriteLock {
    fn drop(&mut self) {
        LOCKS.get().unwrap().lock().unwrap().remove(&self.0);
    }
}
pub fn lock(dir: &Path) -> Result<WriteLock> {
    let path = PathBuf::from(git(
        dir,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )?)
    .canonicalize()?;
    ensure!(
        LOCKS
            .get_or_init(Default::default)
            .lock()
            .unwrap()
            .insert(path.clone()),
        "Another write is running"
    );
    Ok(WriteLock(path))
}
fn capture(mut r: impl Read, limit: usize) -> std::io::Result<(Vec<u8>, bool)> {
    let mut buf = vec![];
    (&mut r).take((limit + 1) as u64).read_to_end(&mut buf)?;
    let truncated = buf.len() > limit;
    if truncated {
        buf.truncate(limit);
        std::io::copy(&mut r, &mut std::io::sink())?;
    }
    Ok((buf, truncated))
}
#[derive(Debug)]
pub struct Output {
    pub ok: bool,
    pub data: Vec<u8>,
    pub err: String,
    pub truncated: bool,
}
impl Output {
    pub fn checked(self) -> Result<Vec<u8>> {
        ensure!(self.ok, "Git failed: {}", self.err);
        ensure!(!self.truncated, "Result exceeded buffer. Narrow the query.");
        Ok(self.data)
    }
    pub fn text(self) -> Result<String> {
        Ok(String::from_utf8(self.checked()?)?
            .trim_end_matches(['\n', '\r'])
            .to_owned())
    }
    pub fn report(&self) -> V {
        json!({"ok":self.ok,"stdout":String::from_utf8_lossy(&self.data),"stderr":self.err,"truncated":self.truncated})
    }
}
thread_local! {pub static CANCEL:std::cell::RefCell<Option<Arc<AtomicBool>>>=const{std::cell::RefCell::new(None)};}
pub fn run(path: &Path, args: &[&str], input: &[u8], write: bool, limit: usize) -> Result<Output> {
    let mut c = Command::new("git");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    c.current_dir(path)
        .args(["--no-pager", "-c", "color.ui=false"])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env_remove("GH_TOKEN")
        .env_remove("GITHUB_TOKEN")
        .env("GIT_EDITOR", "false")
        .env("GIT_SEQUENCE_EDITOR", "false");
    for k in [
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_COMMON_DIR",
        "GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    ] {
        c.env_remove(k);
    }
    if !write {
        c.env("GIT_NO_LAZY_FETCH", "1").args([
            "--no-optional-locks",
            "-c",
            "core.fsmonitor=false",
            "-c",
            if cfg!(windows) {
                "core.hooksPath=NUL"
            } else {
                "core.hooksPath=/dev/null"
            },
            "-c",
            "log.showSignature=false",
        ]);
    }
    let mut child = c
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .context("Start Git")?;
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let a = thread::spawn(move || capture(out, limit));
    let b = thread::spawn(move || capture(err, 65536));
    let mut stdin = child.stdin.take().unwrap();
    let bytes = input.to_vec();
    let writer = thread::spawn(move || stdin.write_all(&bytes));
    let start = Instant::now();
    let status = loop {
        if let Some(s) = child.try_wait()? {
            break s;
        }
        if start.elapsed().as_secs() > if write { 600 } else { 90 }
            || CANCEL.with(|v| {
                v.borrow()
                    .as_ref()
                    .is_some_and(|x| x.load(Ordering::Relaxed))
            })
        {
            let _ = child.kill();
            let _ = child.wait();
            bail!("Git interrupted. Inspect repository state before retrying.")
        }
        thread::sleep(Duration::from_millis(8));
    };
    let (data, truncated) = a.join().unwrap()?;
    let (err, _) = b.join().unwrap()?;
    if status.success() {
        writer.join().unwrap()?;
    }
    Ok(Output {
        data,
        ok: status.success(),
        err: String::from_utf8_lossy(&err).into_owned(),
        truncated,
    })
}
pub fn git(p: &Path, args: &[&str]) -> Result<String> {
    run(p, args, &[], false, LIMIT)?.text()
}
pub fn valid_name(name: &str) -> Result<()> {
    ensure!(
        !name.is_empty()
            && !name.starts_with('-')
            && name != "HEAD"
            && !name.contains("@{")
            && name.len() <= 255
            && !name.contains(['\0', '\n', '\r']),
        "Invalid branch: {name}"
    );
    ensure!(
        git(Path::new("."), &["check-ref-format", "--branch", name])? == name,
        "Invalid branch: {name}"
    );
    Ok(())
}
pub fn resolve(p: &Path, s: &str) -> Result<String> {
    git(
        p,
        &[
            "rev-parse",
            "--verify",
            "--end-of-options",
            &format!("{s}^{{commit}}"),
        ],
    )
}
pub fn refs(p: &Path) -> Result<Refs> {
    let raw = git(
        p,
        &[
            "for-each-ref",
            "--format=%(refname)%09%(objectname)%09%(symref)",
            "refs/heads",
            "refs/remotes",
            "refs/tags",
        ],
    )?;
    Ok(raw
        .lines()
        .filter_map(|l| {
            let mut it = l.split('\t');
            let name = it.next()?;
            let oid = it.next()?;
            if !it.next()?.is_empty() {
                return None;
            }
            Some((name.into(), oid.into()))
        })
        .collect())
}
pub fn snapshot(p: &Path) -> Result<V> {
    let info = git(
        p,
        &[
            "rev-parse",
            "--is-bare-repository",
            "--is-shallow-repository",
        ],
    )?;
    let branch = git(p, &["symbolic-ref", "-q", "HEAD"]).ok();
    let head = resolve(p, "HEAD").ok();
    let ops = git(
        p,
        &[
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            "MERGE_HEAD",
            "--git-path",
            "rebase-merge",
            "--git-path",
            "rebase-apply",
            "--git-path",
            "CHERRY_PICK_HEAD",
            "--git-path",
            "REVERT_HEAD",
            "--git-path",
            "BISECT_START",
        ],
    )?;
    let upstream = git(p, &["rev-parse", "--symbolic-full-name", "@{upstream}"]).ok();
    let fetch = git(p, &["rev-parse", "--git-path", "FETCH_HEAD"])?;
    let fetched = p
        .join(fetch)
        .metadata()
        .ok()
        .and_then(|s| s.modified().ok())
        .map(chrono::DateTime::<chrono::Utc>::from);
    let active: Vec<_> = ops
        .lines()
        .filter(|s| Path::new(s).exists())
        .filter_map(|s| Path::new(s).file_name())
        .collect();
    Ok(
        json!({"refs":refs(p)?,"head":head,"branch":branch,"bare":info.lines().next()==Some("true"),"shallow":info.lines().nth(1)==Some("true"),"operations":active,"upstream":upstream,"fetchHeadModified":fetched,"remotes":git(p,&["remote"])?.lines().collect::<Vec<_>>()}),
    )
}
pub fn status(p: &Path, low: bool) -> Result<V> {
    let raw = git(
        p,
        &[
            "status",
            "--porcelain=v2",
            "--branch",
            "-z",
            if low { "-uno" } else { "-unormal" },
            "--ignore-submodules=all",
        ],
    )?;
    let mut changes = vec![];
    let mut lines = raw.split_terminator('\0');
    while let Some(line) = lines.next() {
        let n = match line.as_bytes().first() {
            Some(b'1') => 9,
            Some(b'2') => 10,
            Some(b'u') => 11,
            _ => 2,
        };
        let parts: Vec<_> = line.splitn(n, ' ').collect();
        if n == 2 && parts[0] == "#" {
            continue;
        }
        changes.push(json!({"type":parts[0],"xy":if n==2{parts[0]}else{parts[1]},"path":parts.last(),"from":if n==10{lines.next()}else{None}}));
    }
    Ok(
        json!({"changes":changes,"untrackedDeferred":low,"stashes":git(p,&["stash","list","--format=%gd%x09%H%x09%gs"])?.lines().collect::<Vec<_>>()}),
    )
}
fn log(p: &Path, tips: &[String], opts: &[&str], fmt: &str) -> Result<String> {
    if tips.is_empty() {
        return Ok(String::new());
    }
    let mut args = vec!["log", "--stdin", "--no-decorate", "--no-notes", fmt];
    args.extend(opts);
    run(p, &args, tips.join("\n").as_bytes(), false, LIMIT)?.text()
}
pub fn graph(p: &Path, q: &V) -> Result<V> {
    let all = refs(p)?;
    let head = resolve(p, "HEAD").ok();
    let selected: Vec<String> =
        serde_json::from_value(q.get("branches").cloned().unwrap_or(json!([])))?;
    let mut tips = BTreeSet::new();
    let mut labels: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (name, oid) in &all {
        labels.entry(oid.clone()).or_default().push(name.clone());
        if !name.starts_with("refs/tags/") && (selected.is_empty() || selected.contains(name)) {
            tips.insert(oid.clone());
        }
    }
    if selected.is_empty() {
        tips.extend(head);
    }
    let tips: Vec<_> = tips.into_iter().collect();
    let count = q["limit"].as_u64().unwrap_or(250).clamp(1, 500) as usize;
    let offset = q["cursor"]["offset"].as_u64().unwrap_or(0);
    let start = q["since"].as_i64().unwrap_or(0);
    let end = q["until"].as_i64().unwrap_or(253402300799);
    ensure!(start >= 0 && end > start, "Invalid interval");
    let key = json!([tips, start, end, selected]);
    if offset > 0 {
        ensure!(
            q["cursor"]["key"] == key,
            "History changed. Reload from first page."
        )
    }
    let mut options = vec![
        "--topo-order".to_string(),
        format!("--skip={offset}"),
        format!("--max-count={}", count + 1),
    ];
    if start > 0 {
        options.push(format!("--since-as-filter=@{start} +0000"))
    }
    if end < 253402300799 {
        options.push(format!("--until=@{} +0000", end - 1))
    }
    let raw = log(
        p,
        &tips,
        &options.iter().map(String::as_str).collect::<Vec<_>>(),
        "--format=%H%x00%P%x00%ct%x00%an%x00%s",
    )?;
    let mut lanes: Vec<Option<String>> = if offset > 0 {
        serde_json::from_value(q["cursor"]["lanes"].clone())?
    } else {
        vec![]
    };
    let mut rows = vec![];
    let mut next = V::Null;
    for line in raw.lines() {
        if rows.len() == count {
            next = json!({"offset":offset+count as u64,"key":key,"lanes":lanes});
            break;
        }
        let f: Vec<_> = line.splitn(5, '\0').collect();
        ensure!(f.len() == 5, "Invalid Git history record");
        let lane = lanes
            .iter()
            .position(|x| x.as_deref() == Some(f[0]))
            .or_else(|| lanes.iter().position(Option::is_none))
            .unwrap_or(lanes.len());
        if lane == lanes.len() {
            lanes.push(None)
        } else {
            lanes[lane] = None
        }
        let mut edges = vec![];
        for (index, oid) in f[1].split_whitespace().enumerate() {
            let dest = lanes
                .iter()
                .position(|x| x.as_deref() == Some(oid))
                .unwrap_or_else(|| {
                    if index == 0 {
                        lane
                    } else {
                        lanes
                            .iter()
                            .position(Option::is_none)
                            .unwrap_or(lanes.len())
                    }
                });
            if dest == lanes.len() {
                lanes.push(None)
            }
            lanes[dest] = Some(oid.to_string());
            edges.push(dest);
        }
        rows.push(json!({"lane":lane,"parentLanes":edges,"id":f[0],"parents":f[1].split_whitespace().collect::<Vec<_>>(),"time":f[2].parse::<i64>()?,"author":f[3],"subject":f[4],"labels":labels.get(f[0]).cloned().unwrap_or_default()}));
    }
    Ok(
        json!({"rows":rows,"cursor":next,"shallow":git(p,&["rev-parse","--is-shallow-repository"])?=="true"}),
    )
}
pub fn summary(p: &Path, since: i64, until: i64) -> Result<V> {
    ensure!(since >= 0 && until > since, "Invalid interval");
    let rows = git(
        p,
        &[
            "for-each-ref",
            "--format=%(refname)%09%(objectname)%09%(committerdate:unix)%09%(upstream)%09%(symref)",
            "refs/heads",
            "refs/remotes",
        ],
    )?;
    let mut branches = BTreeSet::new();
    let mut active = BTreeSet::new();
    let mut tips = BTreeSet::new();
    let mut upstreams = BTreeSet::new();
    for line in rows.lines() {
        let f: Vec<_> = line.split('\t').collect();
        if !f[3].is_empty() {
            upstreams.insert(f[3]);
        }
    }
    for l in rows.lines() {
        let f: Vec<_> = l.split('\t').collect();
        if !f[4].is_empty() {
            continue;
        }
        let name = f[0];
        tips.insert(f[1].to_string());
        if name.starts_with("refs/remotes/") && upstreams.contains(name) {
            continue;
        }
        branches.insert(name);
        if (since..until).contains(&f[2].parse::<i64>()?) {
            active.insert(name);
        }
    }
    let tips: Vec<_> = tips.into_iter().collect();
    let raw = if tips.is_empty() {
        String::new()
    } else {
        git(
            p,
            &[
                "shortlog",
                "-s",
                "--group=format:%aE",
                "--branches",
                "--remotes",
                &format!("--since-as-filter=@{since} +0000"),
                &format!("--until=@{} +0000", until - 1),
            ],
        )?
    };
    let mut authors = BTreeSet::new();
    let mut commits = 0_u64;
    for line in raw.lines() {
        let (count, author) = line
            .trim_start()
            .split_once('\t')
            .context("Malformed author total")?;
        commits += count.parse::<u64>()?;
        authors.insert(author.to_lowercase());
    }
    Ok(
        json!({"branches":branches.len(),"active":active.len(),"commits":commits,"contributors":authors.len(),"shallow":git(p,&["rev-parse","--is-shallow-repository"])?=="true","since":since,"until":until}),
    )
}
pub fn inspect(p: &Path, id: &str) -> Result<V> {
    let id = resolve(p, id)?;
    let raw = git(
        p,
        &[
            "show",
            "--no-patch",
            "--no-notes",
            "--format=%H%x00%P%x00%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%D%x00%B",
            &id,
        ],
    )?;
    let f: Vec<_> = raw.splitn(10, '\0').collect();
    ensure!(f.len() == 10, "Malformed commit");
    Ok(
        json!({"id":id,"parents":f[1].split_whitespace().collect::<Vec<_>>(),"author":[f[2],f[3],f[4]],"committer":[f[5],f[6],f[7]],"refs":f[8],"message":f[9]}),
    )
}
pub fn compare(p: &Path, q: &V) -> Result<V> {
    let target = resolve(p, q["target"].as_str().unwrap_or("HEAD"))?;
    let base = match q["base"].as_str().filter(|s| !s.is_empty()) {
        Some(s) => resolve(p, s)?,
        None => {
            let parents = git(p, &["show", "-s", "--format=%P", &target])?;
            if let Some(oid) = parents.split_whitespace().next() {
                oid.to_owned()
            } else {
                let obj = git(p, &["cat-file", "commit", &target])?;
                ensure!(
                    !obj.lines()
                        .take_while(|l| !l.is_empty())
                        .any(|l| l.starts_with("parent ")),
                    "Shallow boundary. Fetch more history."
                );
                git(p, &["hash-object", "-t", "tree", "--stdin"])?
            }
        }
    };
    let base = if q["mergeBase"] == true {
        let v = git(p, &["merge-base", "--all", &base, &target])?;
        ensure!(!v.contains('\n'), "Multiple merge bases");
        v
    } else {
        base
    };
    let mut args = vec![
        "--literal-pathspecs",
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        if q["low"] == true {
            "--no-renames"
        } else {
            "-M"
        },
    ];
    if let Some(path) = q["file"].as_str() {
        args.extend(["--submodule=short", &base, &target, "--", path]);
        if let Some(from) = q["from"].as_str() {
            args.push(from)
        }
        let result = run(p, &args, &[], false, 512 * 1024)?;
        ensure!(result.ok, "{}", result.err);
        return Ok(
            json!({"base":base,"target":target,"patch":String::from_utf8_lossy(&result.data),"truncated":result.truncated}),
        );
    }
    args.extend(["--raw", "--numstat", "-z", &base, &target, "--"]);
    let data = git(p, &args)?;
    let mut fields = data.split_terminator('\0').peekable();
    let mut files = vec![];
    while fields.peek().is_some_and(|x| x.starts_with(':')) {
        let meta = fields.next().unwrap();
        let code = meta.split_whitespace().last().unwrap();
        let mut path = fields.next().context("Missing path")?;
        let mut from = None;
        if code.starts_with(['R', 'C']) {
            from = Some(path);
            path = fields.next().context("Missing destination")?
        }
        files.push(
            json!({"status":code,"path":path,"from":from,"submodule":meta.contains("160000 ")}),
        );
    }
    for file in &mut files {
        let mut n = fields.next().context("Missing stats")?.splitn(3, '\t');
        let add = n.next().unwrap();
        let del = n.next().context("Missing deletions")?;
        if n.next() == Some("") {
            fields.next();
            fields.next();
        }
        file["binary"] = json!(add == "-");
        file["added"] = json!(add.parse::<usize>().ok());
        file["deleted"] = json!(del.parse::<usize>().ok());
    }
    Ok(json!({"base":base,"target":target,"files":files}))
}
