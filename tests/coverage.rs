use branchline::{
    github::{self, Api, Github},
    service::{catalog, usage},
};
use serde_json::Value as V;
#[test]
#[ignore = "Opt-in anonymous read from api.github.com"]
fn public_api() -> anyhow::Result<()> {
    let api = Github::anonymous()?;
    let v = api.call("GET", "/repos/git/git", V::Null)?;
    assert_eq!(v["full_name"], "git/git");
    let refs = github::branches(&api, "git/git")?;
    assert!(refs.contains_key("refs/heads/master"));
    println!("GitHub returned {} public branches", refs.len());
    Ok(())
}
#[test]
#[ignore = "Enumerates help for each installed built-in. Does not execute the requested actions."]
fn forms() -> anyhow::Result<()> {
    let commands = catalog()?;
    let mut options = 0;
    let mut generic = vec![];
    for cmd in &commands {
        let form = usage(cmd)?;
        if form["options"].as_array().unwrap().is_empty() && !form["guide"].is_string() {
            generic.push(cmd)
        } else {
            options += 1
        }
    }
    println!(
        "{} commands, {options} with flags or command-specific guidance, {} with generic inputs: {generic:?}",
        commands.len(),
        generic.len()
    );
    assert!(
        generic.is_empty(),
        "Add form metadata for uncovered commands"
    );
    Ok(())
}
