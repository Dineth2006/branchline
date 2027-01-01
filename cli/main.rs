mod draft;
mod screen;

use anyhow::{Context, Result, bail, ensure};
use branchline::git;
use serde_json::{Value, json};
use std::{
    env,
    io::{self, IsTerminal, Write},
    path::Path,
    process::Command,
};

fn clean(text: &str) -> String {
    text.chars()
        .map(|c| {
            if c.is_control() && c != '\n' && c != '\t' {
                '�'
            } else {
                c
            }
        })
        .collect()
}

fn history(count: usize) -> Result<String> {
    ensure!((1..=5000).contains(&count), "Choose 1 to 5000 commits");
    let data = git::git(
        Path::new("."),
        &[
            "log",
            "--graph",
            "--no-color",
            "--no-notes",
            "--decorate=short",
            "--format=%h %cs %s%d  ·  %an",
            &format!("-n{count}"),
            "--branches",
            "--remotes",
            "--ignore-missing",
            "HEAD",
            "--",
        ],
    )?;
    Ok(data)
}
fn field(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}
fn comparison(base: Option<&str>, target: &str, file: Option<&str>) -> Result<String> {
    let diff = git::compare(
        Path::new("."),
        &json!({"target":target,"base":base,"file":file}),
    )?;
    if let Some(patch) = diff["patch"].as_str() {
        ensure!(
            diff["truncated"] != true,
            "Patch too large. Use git diff for this file."
        );
        return Ok(patch.into());
    }
    let mut out = format!("{} -> {}\n", field(&diff["base"]), field(&diff["target"]));
    for f in diff["files"].as_array().context("Missing file changes")? {
        let stats = if f["binary"] == true {
            "binary".into()
        } else {
            format!("+{} -{}", f["added"], f["deleted"])
        };
        out.push_str(&format!(
            "{}  {}  {}\n",
            field(&f["status"]),
            field(&f["path"]),
            stats
        ));
    }
    Ok(out)
}
fn details(id: &str) -> Result<String> {
    let info = git::inspect(Path::new("."), id)?;
    let author = &info["author"];
    let hash = field(&info["id"]);
    Ok(format!(
        "Commit  {hash}\nRefs    {}\nAuthor  {} <{}>\nDate    {}\nParents {}\n\n{}\n\n{}",
        field(&info["refs"]),
        field(&author[0]),
        field(&author[1]),
        field(&author[2]),
        info["parents"]
            .as_array()
            .context("Missing parents")?
            .iter()
            .map(field)
            .collect::<Vec<_>>()
            .join(" "),
        field(&info["message"]),
        comparison(None, hash, None)?
    ))
}
fn run() -> Result<()> {
    let mut args = env::args_os().skip(1).collect::<Vec<_>>();
    if args.first().is_some_and(|s| s == "-C") {
        ensure!(args.len() > 1, "Missing repository directory");
        env::set_current_dir(&args[1])?;
        args.drain(..2);
    }
    if args.first().is_some_and(|s| s == "git") {
        let status = Command::new("git").args(&args[1..]).status()?;
        std::process::exit(status.code().unwrap_or(1));
    }
    let words = args
        .iter()
        .map(|s| s.to_str().context("Expected Unicode argument"))
        .collect::<Result<Vec<_>>>()?;
    let tty = io::stdin().is_terminal() && io::stdout().is_terminal();
    let output = match words.as_slice() {
        ["--help" | "-h" | "help"] => include_str!("help.txt").trim_end().into(),
        ["--version"] => format!("branchline-cli {} (preview)", env!("CARGO_PKG_VERSION")),
        [] if tty => return screen::browse(),
        ["browse"] => {
            ensure!(
                tty,
                "Interactive terminal required. Use graph for plain text."
            );
            return screen::browse();
        }
        [] | ["graph"] | ["graph", _] => history(words.get(1).unwrap_or(&"50").parse()?)?,
        ["show", id] => details(id)?,
        ["diff", base, target] | ["diff", base, target, _] => {
            comparison(Some(base), target, words.get(3).copied())?
        }
        ["summary"] | ["summary", _] => {
            let days: i64 = words.get(1).unwrap_or(&"7").parse()?;
            ensure!((1..=36500).contains(&days), "Choose 1 to 36500 days");
            let now = chrono::Utc::now().timestamp();
            let s = git::summary(Path::new("."), (now - days * 86400).max(0), now)?;
            format!(
                "Last {days} days  |  Commits {}  |  Active branches {}/{}  |  Contributors {}",
                s["commits"], s["active"], s["branches"], s["contributors"]
            )
        }
        ["plan", file, rest @ ..] => draft::execute(Path::new(file), rest)?,
        _ => bail!("Invalid arguments. See branchline-cli --help"),
    };
    writeln!(io::stdout(), "{}", clean(&output))?;
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        if e.downcast_ref::<io::Error>()
            .is_some_and(|e| e.kind() == io::ErrorKind::BrokenPipe)
        {
            return;
        }
        eprintln!("Branchline: {}", clean(&format!("{e:#}")));
        std::process::exit(1);
    }
}
