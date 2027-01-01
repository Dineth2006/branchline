use crate::{git, plan::Plan};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use uuid::Uuid;

pub fn recycle_checkout(root: &Path, workspace: &Path) -> Result<()> {
    ensure!(
        root.parent().is_some()
            && root.canonicalize()? == root
            && !workspace.canonicalize()?.starts_with(root)
            && !std::env::current_exe()?.canonicalize()?.starts_with(root),
        "This repository location is protected or changed. Keep local files instead."
    );
    let dotgit = root.join(".git");
    ensure!(
        dotgit.is_dir()
            && dotgit.canonicalize()? == dotgit
            && !dotgit.join("worktrees").try_exists()?,
        "Only standalone checkouts can be recycled. Keep local files for shared or linked worktrees."
    );
    let _lock = git::lock(root)?;
    let top = git::git(root, &["rev-parse", "--show-toplevel"])?;
    ensure!(
        Path::new(&top).canonicalize()? == root,
        "The selected folder is no longer the repository root."
    );
    trash::delete(root).context("Could not move the checkout to the system trash. Close apps using it or choose to keep local files.")?;
    Ok(())
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Project {
    pub id: String,
    pub path: Option<PathBuf>,
    pub github: Option<String>,
    pub opened: i64,
}
#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Data {
    pub projects: Vec<Project>,
    pub mode: Option<String>,
    pub low: bool,
    pub plans: BTreeMap<String, Plan>,
}
impl Data {
    pub fn get(&self, id: &str) -> Result<&Project> {
        self.projects
            .iter()
            .find(|p| p.id == id)
            .context("Select a registered project")
    }
    pub fn register(
        &mut self,
        path: Option<&Path>,
        github: Option<String>,
        locate: Option<&str>,
    ) -> Result<Project> {
        ensure!(
            path.is_some() || github.is_some(),
            "Choose a path or GitHub project"
        );
        let path = path
            .map(|p| -> Result<_> {
                let path = p.canonicalize()?;
                let root = git::git(&path, &["rev-parse", "--show-toplevel"])
                    .or_else(|_| git::git(&path, &["rev-parse", "--absolute-git-dir"]))?;
                Ok(PathBuf::from(root).canonicalize()?)
            })
            .transpose()?;
        if let Some(slug) = github.as_deref() {
            crate::github::slug(slug)?;
        }
        let matches = self.projects.iter().find(|p| {
            if path.is_some() {
                p.path == path
            } else {
                p.path.is_none() && p.github == github
            }
        });
        if let Some(id) = locate {
            self.get(id)?;
            ensure!(matches.is_none_or(|p| p.id == id), "Already registered")
        }
        let id = locate
            .map(String::from)
            .or_else(|| matches.map(|p| p.id.clone()))
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let project = Project {
            id,
            path,
            github: github.or_else(|| matches.and_then(|p| p.github.clone())),
            opened: chrono::Utc::now().timestamp(),
        };
        self.projects.retain(|p| p.id != project.id);
        self.projects.insert(0, project.clone());
        Ok(project)
    }
    pub fn save(&mut self, mut p: Plan) -> Result<Plan> {
        p.validate()?;
        if let Some(id) = &p.project {
            self.get(id)?;
        }
        if p.id.is_empty() {
            p.id = Uuid::new_v4().to_string();
        }
        ensure!(
            self.plans.get(&p.id).map_or(0, |v| v.revision) == p.revision,
            "Draft revision conflict. Reload or import as a copy."
        );
        p.revision += 1;
        self.plans.insert(p.id.clone(), p.clone());
        Ok(p)
    }
}
pub fn load(dir: &Path) -> Result<Data> {
    let path = dir.join("workspace.json");
    match fs::read(path) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Data::default()),
        Err(e) => Err(e.into()),
    }
}
pub fn update<T>(dir: &Path, action: impl FnOnce(&mut Data) -> Result<T>) -> Result<T> {
    fs::create_dir_all(dir)?;
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join("workspace.lock"))?;
    fs2::FileExt::lock_exclusive(&lock)?;
    let mut data = load(dir)?;
    let ret = action(&mut data)?;
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    file.write_all(&serde_json::to_vec(&data)?)?;
    file.as_file().sync_all()?;
    file.persist(dir.join("workspace.json"))?;
    Ok(ret)
}
