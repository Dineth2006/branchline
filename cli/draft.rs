use anyhow::{Context, Result, bail, ensure};
use branchline::{
    git,
    plan::{self, CanvasNode, Plan, PlannedCommit},
};
use serde_json::json;
use std::{fs, io::Write, path::Path};
use uuid::Uuid;

pub fn key(p: &Plan, name: &str) -> String {
    p.items
        .iter()
        .find(|i| i.name == name)
        .map(|i| format!("item:{}", i.id))
        .unwrap_or_else(|| format!("base:{name}"))
}
fn describe(p: &Plan) -> String {
    let mut text = format!("{}   |   {} planned branches\n", p.title, p.items.len());
    let commits = |key: &str| {
        let mut lines = String::new();
        if let Some(node) = p.canvas.get(key) {
            for (n, c) in node.commits.iter().enumerate() {
                lines.push_str(&format!(
                    "    {}. [{}] {}\n",
                    n + 1,
                    if c.done { "x" } else { " " },
                    c.title
                ));
            }
        }
        lines
    };
    for k in p.canvas.keys().filter(|k| k.starts_with("base:")) {
        text.push_str(&format!("{}\n{}", &k[5..], commits(k)));
    }
    for i in &p.items {
        let base = i
            .base
            .strip_prefix("item:")
            .and_then(|id| p.items.iter().find(|item| item.id == id))
            .map_or(&i.base, |item| &item.name);
        text.push_str(&format!(
            "Phase {}   {} --> {}   [{}]\n{}",
            i.phase,
            base,
            i.name,
            i.owner.as_deref().unwrap_or("unassigned"),
            commits(&format!("item:{}", i.id))
        ));
        if let Some(target) = &i.merge_target {
            text.push_str(&format!("    --> merge into {target}\n"))
        }
    }
    text
}
pub fn execute(file: &Path, args: &[&str]) -> Result<String> {
    let new = matches!(args, ["new", _]);
    let mut p: Plan = if let ["new", title] = args {
        serde_json::from_value(json!({"schema":1,"id":"","revision":0,"title":title,"items":[]}))?
    } else {
        ensure!(fs::metadata(file)?.len() <= 1048576, "Draft exceeds 1 MiB");
        serde_json::from_slice(&fs::read(file)?)?
    };
    p.validate()?;
    match args {
        ["new", _] => {}
        ["show"] => return Ok(describe(&p)),
        ["branch", name, base, opts @ ..] if opts.len() <= 2 => {
            ensure!(name != base, "A branch cannot start from itself");
            let parent = key(&p, base);
            let phase = opts.get(1).unwrap_or(&"1").parse::<u16>()?;
            p.items.push(serde_json::from_value(json!({"id":Uuid::new_v4().to_string(),"name":name,
            "base":parent.strip_prefix("base:").unwrap_or(&parent),"owner":opts.first(),"phase":phase}))?);
        }
        ["merge", name, target] => {
            p.items
                .iter_mut()
                .find(|i| i.name == *name)
                .context("Unknown planned branch")?
                .merge_target = Some(target.to_string());
        }
        ["commit", name, title] => {
            let k = key(&p, name);
            p.canvas
                .entry(k)
                .or_insert_with(|| CanvasNode {
                    fork: None,
                    landing: None,
                    position: None,
                    commits: vec![],
                })
                .commits
                .push(PlannedCommit {
                    x: None,
                    title: title.to_string(),
                    done: false,
                });
        }
        ["move", name, n, x] => {
            let k = key(&p, name);
            let index = n
                .parse::<usize>()?
                .checked_sub(1)
                .context("Invalid commit")?;
            let commits = &mut p.canvas.get_mut(&k).context("Missing branch")?.commits;
            let pos = x.parse::<f64>()?;
            ensure!(pos >= 0., "Position outside canvas");
            commits.get_mut(index).context("Unknown commit")?.x = Some(pos);
        }
        ["done" | "toggle", name, n] => {
            let k = key(&p, name);
            let index = n
                .parse::<usize>()?
                .checked_sub(1)
                .context("Numbers start at 1")?;
            let commit = p
                .canvas
                .get_mut(&k)
                .and_then(|v| v.commits.get_mut(index))
                .context("Unknown planned commit")?;
            commit.done = args[0] == "done" || !commit.done;
        }
        [op @ ("preview" | "create"), names @ ..] => {
            let names = if *op == "create" {
                names
                    .strip_suffix(&["--confirm"])
                    .context("Preview first. Append --confirm to create local branches")?
            } else {
                names
            };
            let ids = names
                .iter()
                .map(|name| {
                    p.items
                        .iter()
                        .find(|i| i.name == *name)
                        .map(|i| i.id.clone())
                        .with_context(|| format!("Unknown branch {name}"))
                })
                .collect::<Result<Vec<_>>>()?;
            let repo = Path::new(".");
            let rows = plan::preview(&p, &ids, &git::refs(repo)?)?;
            if *op == "create" {
                return Ok(serde_json::to_string_pretty(&plan::create(repo, &rows)?)?);
            }
            return Ok(serde_json::to_string_pretty(&rows)?);
        }
        _ => bail!("See branchline-cli --help for plan commands"),
    }
    p.validate()?;
    let bytes = serde_json::to_vec_pretty(&p)?;
    ensure!(bytes.len() <= 1048576, "Draft exceeds 1 MiB");
    let mut tmp = tempfile::NamedTempFile::new_in(file.parent().unwrap_or(Path::new(".")))?;
    tmp.write_all(&bytes)?;
    tmp.as_file().sync_all()?;
    if new {
        tmp.persist_noclobber(file)?;
    } else {
        tmp.persist(file)?;
    }
    Ok(describe(&p))
}
