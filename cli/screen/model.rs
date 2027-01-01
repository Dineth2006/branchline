use super::*;
use branchline::plan::Plan;
use std::collections::HashMap;

#[derive(Default, Clone)]
pub struct Node {
    pub x: i32,
    pub lane: usize,
    pub title: String,
    pub note: String,
    pub id: String,
    pub parents: Vec<usize>,
    pub number: usize,
    pub done: bool,
    pub merge: bool,
}
#[derive(Default)]
pub struct Graph {
    pub nodes: Vec<Node>,
    pub branches: Vec<(String, usize)>,
    pub summary: String,
}
impl Graph {
    pub fn live(limit: usize, filter: Option<&str>) -> Result<Self> {
        let repo = Path::new(".");
        let mut rows = vec![];
        let mut cursor = Value::Null;
        loop {
            let page = git::graph(
                repo,
                &json!({"limit":(limit-rows.len()).min(500),"branches":filter.into_iter().collect::<Vec<_>>(),"cursor":cursor}),
            )?;
            rows.extend(
                page["rows"]
                    .as_array()
                    .context("Missing history")?
                    .iter()
                    .cloned(),
            );
            cursor = page["cursor"].clone();
            if rows.len() >= limit || cursor.is_null() {
                break;
            }
        }
        let ids: HashMap<_, _> = rows
            .iter()
            .enumerate()
            .map(|(i, r)| (field(&r["id"]), i))
            .collect();
        let mut g = Self::default();
        for (i, r) in rows.iter().enumerate() {
            let labels = r["labels"]
                .as_array()
                .unwrap()
                .iter()
                .map(|s| short(field(s)))
                .collect::<Vec<_>>()
                .join("  ");
            let date = chrono::DateTime::from_timestamp(r["time"].as_i64().unwrap_or_default(), 0)
                .map(|d| d.format("%Y-%m-%d").to_string())
                .unwrap_or_default();
            let id = field(&r["id"]);
            let parents = r["parents"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(|p| ids.get(field(p)).copied())
                .collect();
            g.nodes.push(Node {
                x: -(i as i32) * 6,
                lane: r["lane"].as_u64().unwrap_or(0) as usize,
                title: clean(field(&r["subject"])),
                note: clean(&format!(
                    "{}  ·  {}  ·  {date}  {labels}",
                    &id[..8],
                    field(&r["author"])
                )),
                id: id.into(),
                parents,
                ..Default::default()
            });
        }
        for (name, id) in git::refs(repo)? {
            if !name.starts_with("refs/tags/") {
                g.branches
                    .push((name, ids.get(id.as_str()).copied().unwrap_or(usize::MAX)))
            }
        }
        let authors = rows
            .iter()
            .map(|r| field(&r["author"]))
            .collect::<std::collections::HashSet<_>>();
        g.summary = format!(
            "{} loaded   •   {} authors   •   {} branches",
            rows.len(),
            authors.len(),
            g.branches.len()
        );
        Ok(g)
    }
    pub fn planned(p: &Plan, base: &str) -> Self {
        let mut g = Self::default();
        let mut names = vec![base.to_owned()];
        for key in p
            .canvas
            .keys()
            .filter_map(|k| k.strip_prefix("base:"))
            .chain(
                p.items
                    .iter()
                    .filter(|i| !i.base.starts_with("item:"))
                    .map(|i| i.base.as_str()),
            )
            .chain(p.items.iter().filter_map(|i| i.merge_target.as_deref()))
        {
            if !names.iter().any(|s| s == key) && !p.items.iter().any(|i| i.name == key) {
                names.push(key.into())
            }
        }
        let mut pending = p.items.iter().collect::<Vec<_>>();
        pending.sort_by_key(|i| i.phase);
        while !pending.is_empty() {
            let Some(i) = pending.iter().position(|i| {
                !i.base.starts_with("item:")
                    || p.items.iter().any(|parent| {
                        format!("item:{}", parent.id) == i.base && names.contains(&parent.name)
                    })
            }) else {
                break;
            };
            names.push(pending.remove(i).name.clone());
        }
        let mut merges = vec![];
        let mut phase = 0;
        let mut start = 0;
        let mut tips = HashMap::<String, usize>::new();
        let mut total = 0;
        let mut done = 0;
        for (lane, name) in names.iter().enumerate() {
            let item = p.items.iter().find(|i| i.name == *name);
            let mut node = Node {
                lane,
                title: name.clone(),
                note: "Base branch".into(),
                ..Default::default()
            };
            if let Some(i) = item {
                if i.phase != phase {
                    g.land(&mut merges, &mut tips);
                    phase = i.phase;
                    start = g.nodes.iter().map(|n| n.x).max().unwrap_or(0);
                }
                let parent = p
                    .items
                    .iter()
                    .find(|a| format!("item:{}", a.id) == i.base)
                    .map_or(&i.base, |a| &a.name);
                if let Some(&idx) = tips.get(parent) {
                    node.parents.push(idx);
                    node.x = g.nodes[idx].x.max(start) + 8;
                }
                node.note = format!(
                    "Phase {}   •   from {}   •   {}",
                    i.phase,
                    parent,
                    i.owner.as_deref().unwrap_or("Unassigned")
                );
            }
            let mut x = node.x;
            g.nodes.push(node);
            if let Some(data) = p.canvas.get(&draft::key(p, name)) {
                for (j, c) in data.commits.iter().enumerate() {
                    x = (x + 6).max((c.x.unwrap_or_default() / 12.) as i32);
                    total += 1;
                    done += usize::from(c.done);
                    g.nodes.push(Node {
                        x,
                        lane,
                        title: c.title.clone(),
                        note: format!(
                            "{name}   •   Commit {}   •   {}",
                            j + 1,
                            if c.done { "Done" } else { "Planned" }
                        ),
                        number: j + 1,
                        done: c.done,
                        parents: vec![g.nodes.len() - 1],
                        ..Default::default()
                    });
                }
            }
            tips.insert(name.clone(), g.nodes.len() - 1);
            g.branches.push((name.clone(), g.nodes.len() - 1));
            if let Some(target) = item.and_then(|i| i.merge_target.as_ref()) {
                merges.push((name.clone(), target.clone()));
            }
        }
        g.land(&mut merges, &mut tips);
        for (name, tip) in &mut g.branches {
            *tip = tips[name];
        }
        g.summary = format!(
            "{}   •   {} branches   •   {done}/{total} done",
            p.title,
            p.items.len()
        );
        g
    }
    fn land(&mut self, merges: &mut Vec<(String, String)>, tips: &mut HashMap<String, usize>) {
        while !merges.is_empty() {
            let Some(i) = merges
                .iter()
                .position(|(name, _)| !merges.iter().any(|(_, target)| name == target))
            else {
                break;
            };
            let (name, target) = merges.remove(i);
            let (Some(&from), Some(&to)) = (tips.get(&name), tips.get(&target)) else {
                continue;
            };
            let idx = self.nodes.len();
            self.nodes.push(Node {
                x: self.nodes[from].x.max(self.nodes[to].x) + 8,
                lane: self.nodes[to].lane,
                title: format!("Merge {name} → {target}"),
                note: "Planned pull request".into(),
                merge: true,
                parents: vec![to, from],
                ..Default::default()
            });
            tips.insert(target, idx);
        }
    }
}
pub fn short(s: &str) -> &str {
    s.strip_prefix("refs/heads/")
        .or_else(|| s.strip_prefix("refs/remotes/"))
        .unwrap_or(s)
}
