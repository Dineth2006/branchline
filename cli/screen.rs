mod model;
mod view;
use super::{clean, details, draft, field};
use anyhow::{Context, Result, ensure};
use branchline::{
    git, github,
    plan::{self, Plan},
};
use crossterm::{
    event::{
        self, DisableMouseCapture, EnableMouseCapture, Event, KeyCode as K, KeyEventKind,
        KeyModifiers, MouseButton, MouseEventKind as M,
    },
    execute,
};
use model::{Graph, Node};
use ratatui::layout::Rect;
use serde_json::{Value, json};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

#[derive(Clone)]
enum Action {
    Branch,
    Commit,
    Merge,
    Create(Vec<plan::Row>),
    Open,
}
struct Popup {
    title: String,
    text: String,
    action: Option<Action>,
    diff: Option<Vec<[String; 2]>>,
}

#[derive(Default)]
struct App {
    live: Graph,
    plan: Graph,
    planning: bool,
    repo: String,
    base: String,
    file: PathBuf,
    pos: usize,
    branch: usize,
    side: bool,
    limit: usize,
    filter: Option<String>,
    start: usize,
    list: Rect,
    tabs: [Rect; 4],
    hits: Vec<(u16, u16, usize)>,
    paths: Vec<(u16, u16, usize)>,
    offset: i32,
    vertical: i32,
    ghost: Option<(u16, u16)>,
    drag: Option<(usize, i32)>,
    popup: Option<Popup>,
    input: String,
    scroll: u16,
    horizontal: u16,
}
fn repo() -> &'static Path {
    Path::new(".")
}
impl App {
    fn new() -> Result<Self> {
        let dir = git::git(
            repo(),
            &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        )?;
        let current =
            git::git(repo(), &["symbolic-ref", "--short", "HEAD"]).unwrap_or("main".into());
        let live = Graph::live(100, None)?;
        let base = ["main", "master"]
            .into_iter()
            .find(|name| {
                live.branches
                    .iter()
                    .any(|(s, _)| s == &format!("refs/heads/{name}"))
            })
            .map(str::to_owned)
            .unwrap_or(current);
        let mut app = Self {
            live,
            base,
            limit: 100,
            file: PathBuf::from(dir).join("branchline-plan.json"),
            repo: std::env::current_dir()?
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into(),
            ..Default::default()
        };
        app.select(0);
        Ok(app)
    }
    fn graph(&self) -> &Graph {
        if self.planning {
            &self.plan
        } else {
            &self.live
        }
    }
    fn select(&mut self, i: usize) {
        self.pos = i.min(self.graph().nodes.len().saturating_sub(1));
        if let Some(n) = self.graph().nodes.get(self.pos) {
            if self.planning {
                self.branch = n.lane
            } else if let Some(idx) = self
                .live
                .branches
                .iter()
                .position(|(_, tip)| *tip == self.pos)
            {
                self.branch = idx
            }
        }
    }
    fn refresh(&mut self, limit: usize, filter: Option<String>) -> Result<()> {
        let g = Graph::live(limit, filter.as_deref())?;
        let pos = self
            .live
            .nodes
            .get(self.pos)
            .and_then(|old| g.nodes.iter().position(|n| n.id == old.id))
            .unwrap_or(0);
        self.limit = limit;
        self.filter = filter;
        self.live = g;
        self.select(pos);
        Ok(())
    }
    fn load(&mut self, path: PathBuf) -> Result<()> {
        let data: Plan = if path.try_exists()? {
            ensure!(fs::metadata(&path)?.len() <= 1048576, "Plan exceeds 1 MiB");
            serde_json::from_slice(&fs::read(&path)?)?
        } else {
            serde_json::from_value(
                json!({"schema":1,"id":"","revision":0,"title":"Local plan","items":[]}),
            )?
        };
        data.validate()?;
        self.plan = Graph::planned(&data, &self.base);
        self.file = path;
        self.planning = true;
        Ok(())
    }
    fn mode(&mut self, planning: bool) -> Result<()> {
        if planning {
            self.load(self.file.clone())?
        }
        self.planning = planning;
        self.side = false;
        self.branch = 0;
        self.select(0);
        Ok(())
    }
    fn edit(&mut self, args: &[&str], target: &str) -> Result<()> {
        if !self.file.try_exists()? {
            draft::execute(&self.file, &["new", "Local plan"])?;
        }
        draft::execute(&self.file, args)?;
        self.load(self.file.clone())?;
        let tip = self
            .plan
            .branches
            .iter()
            .find(|(name, _)| name == target)
            .map_or(0, |b| b.1);
        self.select(tip);
        Ok(())
    }
    fn popup(&mut self, title: &str, text: impl Into<String>, action: Option<Action>) {
        self.scroll = 0;
        self.horizontal = 0;
        self.input.clear();
        self.drag = None;
        self.ghost = None;
        self.popup = Some(Popup {
            title: title.into(),
            text: text.into(),
            action,
            diff: None,
        })
    }
    fn name(&self) -> Result<String> {
        let n = self.plan.nodes.get(self.pos).context("Choose a branch")?;
        Ok(self.plan.branches[n.lane].0.clone())
    }
    fn accept(&mut self, action: Action) -> Result<()> {
        let s = self.input.trim().to_owned();
        ensure!(!s.is_empty(), "Enter a value");
        match action {
            Action::Open => {
                self.load(PathBuf::from(s))?;
                self.select(0)
            }
            Action::Branch => self.edit(&["branch", &s, &self.name()?], &s)?,
            Action::Commit => {
                let name = self.name()?;
                self.edit(&["commit", &name, &s], &name)?
            }
            Action::Merge => self.merge(&s)?,
            Action::Create(rows) => {
                ensure!(s == "CREATE", "Creation cancelled");
                plan::create(repo(), &rows)?;
                self.live = Graph::live(self.limit, None)?;
                self.filter = None;
                self.popup(
                    "Local branch created",
                    "No checkout or push performed. Esc to close.",
                    None,
                )
            }
        }
        Ok(())
    }
    fn merge(&mut self, target: &str) -> Result<()> {
        ensure!(
            self.plan.branches.iter().any(|(s, _)| s == target),
            "Choose a target in this plan"
        );
        let name = self.name()?;
        self.edit(&["merge", &name, target], &name)
    }
    fn branch_select(&mut self) -> Result<()> {
        if let Some((name, idx)) = self.graph().branches.get(self.branch).cloned() {
            if idx == usize::MAX {
                self.refresh(100, Some(name))?;
                self.select(0)
            } else {
                self.select(idx)
            }
        }
        self.side = false;
        Ok(())
    }
    fn tab(&mut self, i: usize) -> Result<()> {
        match i {
            0 | 1 => self.mode(i == 1)?,
            2 => {
                let slug = github::local_remotes(repo())?
                    .into_iter()
                    .next()
                    .context("No GitHub remote")?;
                let now = chrono::Utc::now().timestamp();
                let data = github::overview(&github::Github::connect()?, &slug, now - 604800, now)?;
                let mut text = format!("{slug}    {} open\n\n", data["open"]);
                for pr in data["pulls"].as_array().context("Missing pull requests")? {
                    text += &format!(
                        "#{}   {}\n{} → {}   ·   {}\n{}\n\n",
                        pr["number"],
                        field(&pr["title"]),
                        field(&pr["head"]),
                        field(&pr["base"]),
                        field(&pr["author"]),
                        field(&pr["url"])
                    );
                }
                self.popup("Pull requests   ·   Esc close", text, None)
            }
            _ => self.popup(
                "Settings",
                "Draft file · edits save immediately to this JSON path",
                Some(Action::Open),
            ),
        }
        if i == 3 {
            self.input = self.file.to_string_lossy().into()
        }
        Ok(())
    }
    fn step(&mut self, forward: bool) {
        let (at, len) = if self.side {
            (self.branch, self.graph().branches.len())
        } else {
            (self.pos, self.graph().nodes.len())
        };
        let next = if forward {
            (at + 1).min(len.saturating_sub(1))
        } else {
            at.saturating_sub(1)
        };
        if self.side {
            self.branch = next
        } else {
            self.select(next)
        }
    }
    fn mouse(&mut self, m: event::MouseEvent) -> Result<()> {
        let (x, y) = (m.column, m.row);
        let hit = self
            .hits
            .iter()
            .find(|(a, b, _)| a.abs_diff(x) <= 1 && *b == y)
            .map(|t| t.2);
        match m.kind {
            M::ScrollDown | M::ScrollUp => {
                let down = m.kind == M::ScrollDown;
                if self.popup.is_some() {
                    self.scroll = self.scroll.saturating_add_signed(if down { 1 } else { -1 })
                } else {
                    self.drag = None;
                    self.ghost = None;
                    self.side = self.list.contains((x, y).into());
                    self.step(down)
                }
            }
            _ if self.popup.is_some() => {}
            M::Down(MouseButton::Left) => {
                self.drag = None;
                if let Some(idx) = self.tabs.iter().position(|r| r.contains((x, y).into())) {
                    self.tab(idx)?
                } else if self.list.contains((x, y).into()) {
                    let i = self.start + (y - self.list.y) as usize;
                    if i < self.graph().branches.len() {
                        self.branch = i;
                        self.branch_select()?
                    }
                } else if let Some(i) = hit {
                    self.side = false;
                    if self.planning {
                        self.drag = Some((i, self.plan.nodes[i].x - i32::from(x)))
                    }
                    self.select(i);
                }
            }
            M::Drag(MouseButton::Left) if self.drag.is_some() => self.ghost = Some((x, y)),
            M::Up(MouseButton::Left) => {
                self.ghost = None;
                if let Some((i, offset)) = self.drag.take()
                    && self.planning
                    && i == self.pos
                {
                    let n = &self.plan.nodes[i];
                    let name = self.name()?;
                    if let Some(target) = hit
                        .map(|j| self.plan.nodes[j].lane)
                        .or_else(|| {
                            self.paths
                                .iter()
                                .find(|(cx, cy, _)| *cx == x && *cy == y)
                                .map(|v| v.2)
                        })
                        .filter(|l| *l != n.lane)
                    {
                        self.merge(&self.plan.branches[target].0.clone())?;
                    } else if n.number > 0 && i32::from(x) + offset != n.x {
                        let value = (i32::from(x) + offset).max(0) * 12;
                        self.edit(
                            &["move", &name, &n.number.to_string(), &value.to_string()],
                            &name,
                        )?;
                        self.select(i)
                    }
                }
            }
            _ => {}
        }
        Ok(())
    }
    fn key(&mut self, key: K) -> Result<bool> {
        self.drag = None;
        self.ghost = None;
        if let Some(popup) = &self.popup {
            match key {
                K::Esc => self.popup = None,
                K::Enter if popup.action.is_some() => {
                    let action = self.popup.take().unwrap().action.unwrap();
                    self.accept(action)?
                }
                K::Char(c) if popup.action.is_some() && !c.is_control() => self.input.push(c),
                K::Backspace => {
                    self.input.pop();
                }
                K::Char('q') => self.popup = None,
                K::Down | K::Char('j') => self.scroll = self.scroll.saturating_add(1),
                K::Up | K::Char('k') => self.scroll = self.scroll.saturating_sub(1),
                K::Home => {
                    self.scroll = 0;
                    self.horizontal = 0
                }
                K::Left => self.horizontal = self.horizontal.saturating_sub(8),
                K::Right => self.horizontal = self.horizontal.saturating_add(8),
                K::PageDown => self.scroll = self.scroll.saturating_add(8),
                K::PageUp => self.scroll = self.scroll.saturating_sub(8),
                _ => {}
            }
            return Ok(false);
        }
        match key {
            K::Char('q') | K::Esc => return Ok(true),
            K::Tab => self.side = !self.side,
            K::Char('p') => self.mode(!self.planning)?,
            K::Char('g') => self.tab(2)?,
            K::Char('s') => self.tab(3)?,
            K::Char('?') => self.popup(
                "Keyboard   ·   Esc close",
                include_str!("screen/keys.txt"),
                None,
            ),
            K::Down | K::Char('j') => self.step(true),
            K::Up | K::Char('k') => self.step(false),
            K::Right => self.step(self.planning),
            K::Left => self.step(!self.planning),
            K::Enter if self.side => self.branch_select()?,
            K::Char('r') if !self.planning => self.refresh(100, None)?,
            K::Char('m') if !self.planning => {
                self.refresh((self.limit * 2).min(5000), self.filter.clone())?
            }
            K::Char('d') | K::Enter if !self.planning => {
                let n = self
                    .live
                    .nodes
                    .get(self.pos)
                    .context("No commit selected")?;
                if key == K::Enter {
                    self.popup("Commit   ·   Esc close", details(&n.id)?, None)
                } else {
                    let patch = git::git(
                        repo(),
                        &[
                            "show",
                            "--format=",
                            "--no-ext-diff",
                            "--no-textconv",
                            "--no-color",
                            "--diff-merges=first-parent",
                            "--root",
                            &n.id,
                            "--",
                        ],
                    )?;
                    let rows = split(&clean(&patch));
                    self.popup("Parent / Selected   ·   ← → pan   Esc close", "", None);
                    self.popup.as_mut().unwrap().diff = Some(rows);
                }
            }
            K::Char('b' | 'c' | 'm' | ' ' | 'a') | K::Enter if self.planning => {
                let name = self.name()?;
                match key {
                    K::Char('b') => self.popup(
                        "Plan branch",
                        format!("New branch from {name}"),
                        Some(Action::Branch),
                    ),
                    K::Char('m') => self.popup(
                        "Plan merge",
                        format!("Merge {name} into which branch? This only changes the draft."),
                        Some(Action::Merge),
                    ),
                    K::Char('a') => {
                        let raw = draft::execute(&self.file, &["preview", &name])?;
                        let rows: Vec<plan::Row> = serde_json::from_str(&raw)?;
                        let row = rows.first().context("No branch selected")?;
                        let preview = format!(
                            "{} from {} at {}\nType CREATE to write this local ref.",
                            row.name,
                            row.base,
                            &row.oid[..10]
                        );
                        self.popup("Create local branch", preview, Some(Action::Create(rows)))
                    }
                    K::Char(' ') => {
                        let i = self.pos;
                        let n = self.plan.nodes[i].number;
                        ensure!(n > 0, "Select a planned commit");
                        self.edit(&["toggle", &name, &n.to_string()], &name)?;
                        self.select(i)
                    }
                    _ => self.popup(
                        "Plan commit",
                        format!("Commit title on {name}"),
                        Some(Action::Commit),
                    ),
                }
            }
            _ => {}
        }
        Ok(false)
    }
}
fn split(patch: &str) -> Vec<[String; 2]> {
    let mut rows = Vec::new();
    let mut pending = std::collections::VecDeque::new();
    for line in patch.lines() {
        if line.starts_with('-') {
            pending.push_back(rows.len());
            rows.push([line.into(), String::new()]);
        } else if line.starts_with('+') {
            if let Some(i) = pending.pop_front() {
                rows[i][1] = line.into()
            } else {
                rows.push([String::new(), line.into()])
            }
        } else {
            pending.clear();
            rows.push([line.into(), line.into()]);
        }
    }
    if rows.is_empty() {
        rows.push(["No changes".into(), String::new()])
    }
    rows
}
struct Restore;
impl Drop for Restore {
    fn drop(&mut self) {
        let _ = execute!(io::stdout(), DisableMouseCapture);
        ratatui::restore();
    }
}
pub fn browse() -> Result<()> {
    let mut app = App::new()?;
    let mut term = ratatui::try_init()?;
    let _guard = Restore;
    execute!(io::stdout(), EnableMouseCapture)?;
    loop {
        term.draw(|f| view::draw(f, &mut app))?;
        let result = match event::read()? {
            Event::Key(k) if k.kind != KeyEventKind::Release => {
                if k.code == K::Char('c') && k.modifiers.contains(KeyModifiers::CONTROL) {
                    break;
                }
                app.key(k.code)
            }
            Event::Mouse(m) if !matches!(m.kind, M::Moved) => app.mouse(m).map(|_| false),
            Event::Resize(..) => continue,
            _ => continue,
        };
        match result {
            Ok(true) => break,
            Err(e) => app.popup("Branchline   ·   Esc close", format!("{e:#}"), None),
            _ => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ratatui::{Terminal, backend::TestBackend};

    fn render(app: &mut App, w: u16, h: u16) -> String {
        let mut terminal = Terminal::new(TestBackend::new(w, h)).unwrap();
        terminal.draw(|f| view::draw(f, app)).unwrap();
        terminal
            .backend()
            .buffer()
            .content
            .iter()
            .map(|c| c.symbol())
            .collect()
    }
    fn mouse(x: u16, y: u16, kind: M) -> event::MouseEvent {
        event::MouseEvent {
            kind,
            column: x,
            row: y,
            modifiers: KeyModifiers::NONE,
        }
    }
    #[test]
    fn plan_edit_drag_merge_and_reload() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let mut app = App {
            file: tmp.path().join("website.json"),
            base: "main".into(),
            ..Default::default()
        };
        app.key(K::Char('p'))?;
        assert!(!app.file.exists());
        for (k, text) in [('b', "frontend"), ('c', "Home page"), ('c', "Login")] {
            app.key(K::Char(k))?;
            for ch in text.chars() {
                app.key(K::Char(ch))?;
            }
            app.key(K::Enter)?;
        }
        app.key(K::Char(' '))?;
        assert!(app.plan.nodes[3].done);
        for (w, h) in [(15, 6), (36, 12), (56, 19), (80, 24), (120, 32)] {
            render(&mut app, w, h);
        }
        let (x, y, _) = app.hits[3];
        app.mouse(mouse(x, y, M::Down(MouseButton::Left)))?;
        app.mouse(mouse(x + 6, y, M::Drag(MouseButton::Left)))?;
        render(&mut app, 120, 32);
        app.mouse(mouse(x + 6, y, M::Up(MouseButton::Left)))?;
        assert_eq!(app.plan.nodes[3].x, 26);
        render(&mut app, 120, 32);
        let (x, y, _) = app.hits[3];
        let (a, b, _) = app.hits[0];
        app.mouse(mouse(x, y, M::Down(MouseButton::Left)))?;
        app.mouse(mouse(a + 10, b, M::Up(MouseButton::Left)))?;
        app.mode(false)?;
        app.mode(true)?;
        let text = render(&mut app, 120, 32);
        assert!(text.contains("frontend") && text.contains('◆'));
        assert_eq!(app.plan.nodes[4].parents, [0, 3]);
        assert!(app.plan.nodes[3].done);
        Ok(())
    }
    #[test]
    fn patch_alignment() {
        let rows = split("@@ a\n-before\n-second\n+after\n context\n+last");
        assert_eq!(rows[1], ["-before", "+after"]);
        assert_eq!(rows[2], ["-second", ""]);
        assert_eq!(rows[4], ["", "+last"]);
    }
}
