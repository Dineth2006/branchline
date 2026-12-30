use crate::git::{self, Refs};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value as V, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};
use uuid::Uuid;
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    pub schema: u32,
    pub id: String,
    pub revision: u64,
    pub title: String,
    #[serde(default)]
    pub project: Option<String>,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub release: Option<String>,
    pub items: Vec<Item>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub canvas: BTreeMap<String, CanvasNode>,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct CanvasNode {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fork: Option<[f64; 3]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub landing: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<[f64; 2]>,
    #[serde(default)]
    pub commits: Vec<PlannedCommit>,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct PlannedCommit {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    pub title: String,
    #[serde(default)]
    pub done: bool,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Item {
    pub id: String,
    pub name: String,
    pub base: String,
    #[serde(default)]
    pub owner: Option<String>,
    #[serde(default)]
    pub date: Option<chrono::NaiveDate>,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub merge_target: Option<String>,
    #[serde(default = "first_phase")]
    pub phase: u16,
    #[serde(default)]
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub completed: bool,
    #[serde(default)]
    pub pinned: Option<String>,
}
fn first_phase() -> u16 {
    1
}
fn visit<'a>(
    p: &'a Plan,
    id: &'a str,
    stack: &mut BTreeSet<&'a str>,
    seen: &mut BTreeSet<&'a str>,
) -> Result<()> {
    if seen.contains(id) {
        return Ok(());
    }
    ensure!(stack.insert(id), "Dependency cycle at {id}");
    let i = p
        .items
        .iter()
        .find(|i| i.id == id)
        .with_context(|| format!("Missing dependency: {id}"))?;
    for dep in &i.dependencies {
        visit(p, dep, stack, seen)?
    }
    if let Some(parent) = i.base.strip_prefix("item:") {
        visit(p, parent, stack, seen)?
    }
    stack.remove(id);
    seen.insert(id);
    Ok(())
}
impl Plan {
    pub fn validate(&self) -> Result<V> {
        ensure!(
            self.schema == 1 && !self.title.trim().is_empty() && self.items.len() <= 256,
            "Expected schema 1, title and at most 256 items"
        );
        let mut ids = BTreeSet::new();
        let mut names = BTreeSet::new();
        let mut assigned = 0;
        let mut checked = BTreeSet::new();
        for i in &self.items {
            ensure!((1..=256).contains(&i.phase), "Choose phase 1 to 256");
            if let Some(parent) = i
                .base
                .strip_prefix("item:")
                .and_then(|id| self.items.iter().find(|p| p.id == id))
            {
                ensure!(
                    parent.phase <= i.phase,
                    "A branch cannot start before its base"
                );
            }
            let mut cursor = i;
            for _ in 0..=self.items.len() {
                let Some(target) = cursor
                    .merge_target
                    .as_ref()
                    .and_then(|name| self.items.iter().find(|p| &p.name == name))
                else {
                    break;
                };
                ensure!(target.id != i.id, "Circular planned merge");
                ensure!(
                    target.phase <= cursor.phase,
                    "Merge target starts in a later phase"
                );
                ensure!(
                    target.phase == cursor.phase || target.merge_target.is_none(),
                    "Merge target already merged in an earlier phase"
                );
                cursor = target;
            }
            ensure!(
                !i.id.is_empty() && ids.insert(&i.id),
                "Duplicate or empty item ID"
            );
            for s in std::iter::once(&i.name)
                .chain(i.merge_target.iter())
                .chain((!i.base.starts_with("item:") && i.base != "virtual").then_some(&i.base))
            {
                if checked.insert(s.as_str()) {
                    git::valid_name(s)?
                }
            }
            if let Some(pin) = &i.pinned {
                ensure!(
                    matches!(pin.len(), 40 | 64) && pin.bytes().all(|c| c.is_ascii_hexdigit()),
                    "Invalid pinned ID"
                )
            }
            ensure!(
                names.insert(i.name.to_lowercase()),
                "Duplicate branch {}",
                i.name
            );
            if i.owner.as_ref().is_some_and(|s| !s.trim().is_empty()) {
                assigned += 1
            }
        }
        for name in &names {
            for (idx, _) in name.match_indices('/') {
                ensure!(
                    !names.contains(&name[..idx]),
                    "Branch prefix collision at {name}"
                )
            }
        }
        let mut seen = BTreeSet::new();
        ensure!(self.canvas.len() <= 1024, "Too many canvas nodes");
        for (key, node) in &self.canvas {
            if let Some(id) = key.strip_prefix("item:") {
                ensure!(
                    self.items.iter().any(|i| i.id == id),
                    "Missing planned branch"
                );
            } else {
                let base = key.strip_prefix("base:").context("Invalid canvas node")?;
                if base != "virtual" && checked.insert(base) {
                    git::valid_name(base)?;
                }
            }
            ensure!(
                node.position
                    .into_iter()
                    .flatten()
                    .chain(node.fork.into_iter().flatten())
                    .chain(node.landing)
                    .chain(node.commits.iter().filter_map(|c| c.x))
                    .all(|v| v.is_finite() && v.abs() <= 1_000_000.),
                "Invalid node position"
            );
            ensure!(
                node.commits.len() <= 256
                    && node
                        .commits
                        .iter()
                        .all(|c| !c.title.trim().is_empty() && c.title.chars().count() <= 200),
                "Use up to 256 planned commits per branch with titles of 1 to 200 characters"
            );
        }
        for i in &self.items {
            visit(self, &i.id, &mut BTreeSet::new(), &mut seen)?
        }
        Ok(
            json!({"planned":self.items.len(),"assigned":assigned,"unassigned":self.items.len()-assigned,"target":usize::from(self.release.is_some())}),
        )
    }
    pub fn portable(&self) -> Self {
        let mut v = self.clone();
        v.project = None;
        for node in v.canvas.values_mut() {
            for commit in &mut node.commits {
                commit.done = false;
            }
        }
        for item in &mut v.items {
            item.completed = false;
        }
        v.id = String::new();
        v.revision = 0;
        v
    }
    pub fn import(raw: &str) -> Result<Self> {
        ensure!(raw.len() <= 1024 * 1024, "Plan exceeds 1 MiB");
        let mut p = serde_json::from_str::<Self>(raw)?.portable();
        p.validate()?;
        p.id = Uuid::new_v4().to_string();
        Ok(p)
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Row {
    pub id: String,
    pub name: String,
    pub base: String,
    pub oid: String,
}
pub fn preview(p: &Plan, selected: &[String], refs: &Refs) -> Result<Vec<Row>> {
    p.validate()?;
    ensure!(!selected.is_empty(), "Select branches");
    let mut result = vec![];
    let mut unique = BTreeSet::new();
    for id in selected {
        ensure!(unique.insert(id), "Duplicate selection");
        let item = p
            .items
            .iter()
            .find(|i| &i.id == id)
            .context("Unknown selection")?;
        ensure!(
            item.base != "virtual",
            "Bind virtual base to an existing branch first"
        );
        let parent = if let Some(pid) = item.base.strip_prefix("item:") {
            &p.items.iter().find(|i| i.id == pid).unwrap().name
        } else {
            &item.base
        };
        let oid = refs
            .get(&format!("refs/heads/{parent}"))
            .with_context(|| format!("Base {parent} does not exist yet"))?;
        if let Some(pin) = &item.pinned {
            ensure!(pin == oid, "Base {parent} moved. Review and rebind.")
        }
        for dep in &item.dependencies {
            let d = p.items.iter().find(|i| &i.id == dep).unwrap();
            ensure!(
                d.completed,
                "Dependency {} needs manual completion confirmation",
                d.name
            );
        }
        let dest = format!("refs/heads/{}", item.name).to_lowercase();
        ensure!(
            !refs.keys().any(|s| {
                let x = s.to_lowercase();
                x == dest || x.starts_with(&(dest.clone() + "/")) || dest.starts_with(&(x + "/"))
            }),
            "Branch collision: {}",
            item.name
        );
        result.push(Row {
            id: id.clone(),
            base: parent.clone(),
            name: item.name.clone(),
            oid: oid.clone(),
        });
    }
    Ok(result)
}
pub fn create(path: &Path, rows: &[Row]) -> Result<V> {
    let _guard = git::lock(path)?;
    let mut tx = "start\n".to_string();
    let mut checks = BTreeMap::new();
    for r in rows {
        git::valid_name(&r.name)?;
        git::valid_name(&r.base)?;
        ensure!(
            matches!(r.oid.len(), 40 | 64) && r.oid.bytes().all(|c| c.is_ascii_hexdigit()),
            "Invalid commit"
        );
        checks.insert(&r.base, &r.oid);
    }
    for (base, oid) in checks {
        tx += &format!("verify refs/heads/{base} {oid}\n")
    }
    for r in rows {
        tx += &format!("create refs/heads/{} {}\n", r.name, r.oid)
    }
    tx += "prepare\ncommit\n";
    git::run(path, &["update-ref", "--stdin"], tx.as_bytes(), true, 4096)?.checked()?;
    Ok(json!({"created":rows}))
}
pub fn publish(path: &Path, remote: &str, rows: &[Row]) -> Result<V> {
    let _guard = git::lock(path)?;
    ensure!(
        git::git(path, &["remote"])?.lines().any(|x| x == remote) && !remote.starts_with('-'),
        "Unknown remote"
    );
    let mut args = vec![
        "push".to_string(),
        "--porcelain".into(),
        "--atomic".into(),
        "--no-follow-tags".into(),
    ];
    for r in rows {
        git::valid_name(&r.name)?;
        ensure!(
            git::resolve(path, &format!("refs/heads/{}", r.name))? == r.oid,
            "Local tip moved"
        );
        args.push(format!("--force-with-lease=refs/heads/{}:", r.name));
    }
    args.push(remote.into());
    for r in rows {
        args.push(format!("{}:refs/heads/{}", r.oid, r.name));
    }
    let args: Vec<_> = args.iter().map(String::as_str).collect();
    Ok(git::run(path, &args, &[], true, 65536)?.report())
}
