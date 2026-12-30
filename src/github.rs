use crate::{git::Refs, plan::Row};
use anyhow::{Context, Result, bail, ensure};
use reqwest::blocking::Client;
use serde_json::{Value as V, json};
use std::{io::Read, time::Duration};

// Keep credentials and raw remote URLs out of project metadata and the WebView.
fn remote_slug(url: &str) -> Option<String> {
    let path = if let Some((scheme, rest)) = url.split_once("://") {
        if !matches!(scheme, "https" | "http" | "ssh" | "git") {
            return None;
        }
        let (authority, path) = rest.split_once('/')?;
        let host = authority.rsplit('@').next()?.split(':').next()?;
        if !host.eq_ignore_ascii_case("github.com")
            && !(scheme == "ssh" && host.eq_ignore_ascii_case("ssh.github.com"))
        {
            return None;
        }
        path
    } else {
        let (host, path) = url.split_once(':')?;
        if !host.rsplit('@').next()?.eq_ignore_ascii_case("github.com") {
            return None;
        }
        path
    };
    let path = path.trim_end_matches('/');
    let name = path.strip_suffix(".git").unwrap_or(path);
    slug(name).ok()?;
    Some(name.to_string())
}

pub fn local_remotes(path: &std::path::Path) -> Result<Vec<String>> {
    let raw = crate::git::git(path, &["remote", "-v"])
        .map_err(|_| anyhow::anyhow!("Choose a folder inside an existing Git repository."))?;
    let mut names: Vec<String> = vec![];
    for line in raw.lines() {
        let Some((remote, url)) = line.split_once('\t') else {
            continue;
        };
        let Some(name) = url.strip_suffix(" (fetch)").and_then(remote_slug) else {
            continue;
        };
        if names.iter().any(|s| s.eq_ignore_ascii_case(&name)) {
            continue;
        }
        if remote == "origin" {
            names.insert(0, name)
        } else {
            names.push(name)
        }
    }
    Ok(names)
}

pub fn slug(s: &str) -> Result<()> {
    let parts: Vec<_> = s.split('/').collect();
    ensure!(
        parts.len() == 2
            && parts.iter().all(|p| !p.is_empty()
                && *p != "."
                && *p != ".."
                && p.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))),
        "Use owner/repository"
    );
    Ok(())
}
fn client() -> Result<Client> {
    Ok(Client::builder()
        .user_agent("Branchline/0.1")
        .timeout(Duration::from_secs(25))
        .redirect(reqwest::redirect::Policy::none())
        .build()?)
}
fn credential() -> Result<keyring::Entry> {
    Ok(keyring::Entry::new("dev.branchline.desktop", "github.com")?)
}
// GitHub rotates refresh tokens. Serialize renewal and account changes.
static LOGIN: std::sync::Mutex<()> = std::sync::Mutex::new(());
#[derive(serde::Serialize, serde::Deserialize)]
struct Session {
    client_id: String,
    access_token: String,
    refresh_token: String,
    expires: i64,
}
impl Session {
    fn from_response(id: &str, data: &V, now: i64) -> Result<Self> {
        let field = |key: &str| {
            data[key]
                .as_str()
                .filter(|v| !v.is_empty())
                .map(String::from)
                .context("Incomplete GitHub session. Sign in again.")
        };
        Ok(Self {
            client_id: id.into(),
            access_token: field("access_token")?,
            refresh_token: field("refresh_token")?,
            expires: now.saturating_add(
                data["expires_in"]
                    .as_i64()
                    .filter(|n| *n > 0)
                    .context("Missing GitHub expiration")?,
            ),
        })
    }
}
fn resolve_session(
    saved: &str,
    now: i64,
    renew: impl FnOnce(V) -> Result<V>,
) -> Result<(String, Option<String>)> {
    if !saved.starts_with('{') {
        return Ok((saved.into(), None));
    }
    let old: Session =
        serde_json::from_str(saved).context("Invalid GitHub session. Sign in again.")?;
    if old.expires > now + 90 {
        return Ok((old.access_token, None));
    }
    let data = renew(
        json!({"client_id":old.client_id,"grant_type":"refresh_token","refresh_token":old.refresh_token}),
    )?;
    ensure!(
        data["error"].is_null(),
        "Could not renew GitHub access. Sign in again."
    );
    let next = Session::from_response(&old.client_id, &data, now)?;
    let encoded = serde_json::to_string(&next)?;
    Ok((next.access_token, Some(encoded)))
}
fn environment_token() -> Option<String> {
    std::env::var("GH_TOKEN").ok().filter(|s| !s.is_empty())
}
pub fn has_login() -> bool {
    environment_token().is_some() || credential().and_then(|e| Ok(e.get_password()?)).is_ok()
}
pub fn disconnect() -> Result<()> {
    let _guard = LOGIN.lock().unwrap();
    credential()?.delete_credential()?;
    Ok(())
}
pub fn configured_id() -> Option<String> {
    std::env::var("BRANCHLINE_CLIENT_ID")
        .ok()
        .or_else(|| option_env!("BRANCHLINE_CLIENT_ID").map(String::from))
        .filter(|id| !id.trim().is_empty())
}
pub fn save_login(token: &str) -> Result<V> {
    store_login(token, None)
}
fn store_login(token: &str, session: Option<Session>) -> Result<V> {
    ensure!(
        std::env::var("GH_TOKEN").unwrap_or_default().is_empty(),
        "GH_TOKEN overrides saved sign-ins. Remove it from the app environment to switch accounts."
    );
    let token = token.trim();
    ensure!(
        !token.is_empty() && token.bytes().all(|b| b.is_ascii_graphic()),
        "Enter a GitHub access token."
    );
    let api = Github {
        client: client()?,
        token: Some(token.to_string()),
    };
    let profile = api.call("GET", "/user", V::Null)?;
    let login = profile["login"]
        .as_str()
        .context("GitHub did not return an account name.")?;
    let _guard = LOGIN.lock().unwrap();
    if let Some(session) = session {
        credential()?.set_password(&serde_json::to_string(&session)?)?;
    } else {
        credential()?.set_password(token)?;
    }
    Ok(json!({"connected":true,"login":login}))
}
pub fn device(code: Option<&str>, custom_id: Option<&str>) -> Result<V> {
    let id = custom_id
        .filter(|id| !id.is_empty())
        .map(String::from)
        .or_else(configured_id)
        .context("Enter the public client ID of a GitHub app with device flow enabled.")?;
    let body = if let Some(code) = code {
        json!({"client_id":id,"device_code":code,"grant_type":"urn:ietf:params:oauth:grant-type:device_code"})
    } else {
        json!({"client_id":id})
    };
    let endpoint = if code.is_some() {
        "oauth/access_token"
    } else {
        "device/code"
    };
    let v = oauth(endpoint, body)?;
    if let Some(token) = v["access_token"].as_str() {
        let session = if v["refresh_token"].is_string() {
            Some(Session::from_response(
                &id,
                &v,
                chrono::Utc::now().timestamp(),
            )?)
        } else {
            None
        };
        return store_login(token, session);
    }
    Ok(
        json!({"error":v["error"],"device_code":v["device_code"],"user_code":v["user_code"],"interval":v["interval"],"expires_in":v["expires_in"]}),
    )
}
fn oauth(endpoint: &str, body: V) -> Result<V> {
    Ok(client()?
        .post(format!("https://github.com/login/{endpoint}"))
        .header("Accept", "application/json")
        .json(&body)
        .send()?
        .error_for_status()?
        .json()?)
}
pub trait Api {
    fn call(&self, method: &str, path: &str, data: V) -> Result<V>;
}
pub struct Github {
    client: Client,
    token: Option<String>,
}
impl Github {
    pub fn anonymous() -> Result<Self> {
        Ok(Self {
            client: client()?,
            token: None,
        })
    }
    pub fn authenticated(&self) -> bool {
        self.token.is_some()
    }
    pub fn connect() -> Result<Self> {
        let _guard = LOGIN.lock().unwrap();
        let token = if let Some(t) = environment_token() {
            Some(t)
        } else if let Ok(saved) = credential()?.get_password() {
            let (token, update) =
                resolve_session(&saved, chrono::Utc::now().timestamp(), |body| {
                    oauth("oauth/access_token", body)
                })?;
            if let Some(value) = update {
                credential()?.set_password(&value)?;
            }
            Some(token)
        } else {
            None
        };
        Ok(Self {
            client: client()?,
            token,
        })
    }
}
impl Api for Github {
    fn call(&self, method: &str, path: &str, data: V) -> Result<V> {
        ensure!(
            path.starts_with('/') && !path.contains(".."),
            "Invalid API path"
        );
        let mut request = self
            .client
            .request(method.parse()?, format!("https://api.github.com{path}"))
            .header("Accept", "application/vnd.github+json");
        if let Some(t) = &self.token {
            request = request.bearer_auth(t)
        } else {
            ensure!(method == "GET", "Connect GitHub for writes")
        }
        if !data.is_null() {
            request = request.json(&data)
        }
        let r = request.send()?;
        let status = r.status();
        let reset = r
            .headers()
            .get("x-ratelimit-reset")
            .and_then(|h| h.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let mut buf = vec![];
        r.take(8_388_609).read_to_end(&mut buf)?;
        ensure!(buf.len() <= 8388608, "GitHub response too large");
        let body: V = serde_json::from_slice(&buf).unwrap_or(V::Null);
        ensure!(
            status.is_success(),
            "GitHub {status}: {} (rate limit reset: {reset})",
            body["message"].as_str().unwrap_or("Request failed")
        );
        ensure!(!body.is_null(), "Invalid GitHub response");
        Ok(body)
    }
}
fn get(api: &dyn Api, path: &str) -> Result<V> {
    api.call("GET", path, V::Null)
}
fn pages(api: &dyn Api, path: &str, mut accept: impl FnMut(&V) -> Result<()>) -> Result<()> {
    for page in 1..=100 {
        let sep = if path.contains('?') { "&" } else { "?" };
        let list = get(api, &format!("{path}{sep}per_page=100&page={page}"))?;
        let rows = list.as_array().context("Expected a list")?;
        for row in rows {
            accept(row)?
        }
        if rows.len() < 100 {
            return Ok(());
        }
    }
    bail!("GitHub page limit reached. Results incomplete.")
}
pub fn branches(api: &dyn Api, repo: &str) -> Result<Refs> {
    slug(repo)?;
    let mut refs = Refs::new();
    pages(api, &format!("/repos/{repo}/branches"), |b| {
        refs.insert(
            format!(
                "refs/heads/{}",
                b["name"].as_str().context("Missing branch")?
            ),
            b["commit"]["sha"].as_str().context("Missing SHA")?.into(),
        );
        Ok(())
    })?;
    Ok(refs)
}
fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-_./".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}
fn read_ref(api: &dyn Api, repo: &str, name: &str) -> Result<String> {
    let value = get(
        api,
        &format!("/repos/{repo}/git/ref/heads/{}", encode(name)),
    )?;
    Ok(value["object"]["sha"]
        .as_str()
        .context("Missing ref")?
        .into())
}
pub fn create(api: &dyn Api, repo: &str, rows: &[Row]) -> Result<V> {
    slug(repo)?;
    let mut results = vec![];
    for row in rows {
        let state = match read_ref(api, repo, &row.base) {
            Ok(id) if id == row.oid => {
                let result = api.call(
                    "POST",
                    &format!("/repos/{repo}/git/refs"),
                    json!({"ref":format!("refs/heads/{}",row.name),"sha":row.oid}),
                );
                let observed = read_ref(api, repo, &row.name);
                match (result, observed) {
                    (Ok(created), Ok(id)) if id == row.oid && created["object"]["sha"] == id => {
                        json!({"state":"created","sha":id})
                    }
                    (response, Ok(id)) => {
                        json!({"state":if id==row.oid{"already present or unconfirmed"}else{"conflict"},"sha":id,"error":response.err().map(|e|e.to_string())})
                    }
                    (response, Err(e)) => {
                        json!({"state":"unknown","error":response.err().map(|e|e.to_string()),"verification":e.to_string()})
                    }
                }
            }
            Ok(_) => json!({"state":"blocked","reason":"Base moved"}),
            Err(e) => json!({"state":"blocked","reason":e.to_string()}),
        };
        results.push(json!({"name":row.name,"result":state}));
    }
    Ok(json!(results))
}
fn compact(p: &V) -> V {
    json!({"number":p["number"],"title":p["title"],"url":p["html_url"],"author":p["user"]["login"],"head":p["head"]["ref"],"source":p["head"]["repo"]["full_name"],"sha":p["head"]["sha"],"base":p["base"]["ref"],"baseSha":p["base"]["sha"],"draft":p["draft"],"state":p["state"],"merged":p["merged"],"mergeable":p["mergeable"],"mergeState":p["mergeable_state"]})
}
pub fn overview(api: &dyn Api, repo: &str, since: i64, until: i64) -> Result<V> {
    slug(repo)?;
    let root = format!("/repos/{repo}");
    let info = get(api, &root)?;
    let mut prs = vec![];
    pages(api, &format!("{root}/pulls?state=open"), |p| {
        prs.push(compact(p));
        Ok(())
    })?;
    let mut merged = 0;
    let mut complete = false;
    for page in 1..=100 {
        let data = get(
            api,
            &format!(
                "{root}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page={page}"
            ),
        )?;
        let rows = data.as_array().context("Expected closed PRs")?;
        for p in rows {
            if let Some(s) = p["merged_at"].as_str()
                && (since..until).contains(&chrono::DateTime::parse_from_rfc3339(s)?.timestamp())
            {
                merged += 1
            }
            if let Some(s) = p["updated_at"].as_str()
                && chrono::DateTime::parse_from_rfc3339(s)?.timestamp() < since
            {
                complete = true;
                break;
            }
        }
        if rows.len() < 100 {
            complete = true
        }
        if complete {
            break;
        }
    }
    Ok(
        json!({"repository":info["full_name"],"id":info["id"],"description":info["description"],"default":info["default_branch"],"permissions":info["permissions"],"open":prs.len(),"pulls":prs,"merged":complete.then_some(merged),"asOf":chrono::Utc::now().to_rfc3339(),"methods":{"merge":info["allow_merge_commit"],"squash":info["allow_squash_merge"],"rebase":info["allow_rebase_merge"]}}),
    )
}
pub fn inspect(api: &dyn Api, repo: &str, n: u64) -> Result<V> {
    slug(repo)?;
    let root = format!("/repos/{repo}");
    let pr = get(api, &format!("{root}/pulls/{n}"))?;
    let mut v = compact(&pr);
    let sha = v["sha"].as_str().context("Missing head")?.to_owned();
    let mut reviews = vec![];
    let res = pages(api, &format!("{root}/pulls/{n}/reviews"), |r| {
        reviews.push(json!([r["user"]["login"], r["state"], r["commit_id"]]));
        Ok(())
    });
    v["reviews"] = match res {
        Ok(()) => json!(reviews),
        Err(e) => json!({"unavailable":e.to_string()}),
    };
    v["checks"] = match get(
        api,
        &format!("{root}/commits/{sha}/check-runs?per_page=100"),
    ) {
        Ok(r) => {
            json!({"total":r["total_count"],"firstPage":r["check_runs"].as_array().map(|a|a.iter().map(|c|json!([c["name"],c["status"],c["conclusion"]])).collect::<Vec<_>>())})
        }
        Err(e) => json!({"unavailable":e.to_string()}),
    };
    Ok(v)
}
pub fn open_pr(api: &dyn Api, repo: &str, q: &V) -> Result<V> {
    slug(repo)?;
    let title = q["title"].as_str().context("Missing title")?;
    let base = q["base"].as_str().context("Missing base")?;
    let head = q["head"].as_str().context("Missing head")?;
    ensure!(
        !title.trim().is_empty() && head != base,
        "Choose different branches and a title"
    );
    let (owner, branch) = head
        .split_once(':')
        .unwrap_or((repo.split_once('/').unwrap().0, head));
    slug(&format!("{owner}/repo"))?;
    crate::git::valid_name(branch)?;
    crate::git::valid_name(base)?;
    let path = format!("/repos/{repo}/pulls");
    let search = format!(
        "{path}?state=open&head={}%3A{}&base={}",
        encode(owner),
        encode(branch),
        encode(base)
    );
    let existing = get(api, &search)?;
    ensure!(
        existing.as_array().is_some_and(|a| a.is_empty()),
        "Open pull request already exists"
    );
    let data = json!({"head":head,"base":base,"title":title,"body":q["body"].as_str().unwrap_or(""),"draft":q["draft"]==true});
    match api.call("POST", &path, data) {
        Ok(v) => Ok(compact(&v)),
        Err(e) => Ok(
            json!({"error":e.to_string(),"recheck":get(api,&search).ok().and_then(|a|a.as_array().map(|p|p.iter().map(compact).collect::<Vec<_>>()))}),
        ),
    }
}
pub fn merge(api: &dyn Api, repo: &str, review: &V, method: &str) -> Result<V> {
    slug(repo)?;
    ensure!(
        matches!(method, "merge" | "rebase" | "squash"),
        "Invalid method"
    );
    let n = review["number"].as_u64().context("Review the PR first")?;
    let path = format!("/repos/{repo}/pulls/{n}");
    let pr = get(api, &path)?;
    let current = compact(&pr);
    for k in ["sha", "base", "baseSha", "source", "head"] {
        ensure!(
            current[k].is_string() && current[k] == review[k],
            "PR changed. Review again."
        )
    }
    ensure!(
        pr["state"] == "open"
            && pr["draft"] == false
            && pr["mergeable"] == true
            && matches!(pr["mergeable_state"].as_str(), Some("clean" | "has_hooks")),
        "PR blocked, pending checks, draft or conflicting"
    );
    let info = get(api, &format!("/repos/{repo}"))?;
    let key = if method == "merge" {
        "allow_merge_commit".into()
    } else {
        format!("allow_{method}_merge")
    };
    ensure!(info[key] == true, "Merge method disabled or unavailable");
    let result = api.call(
        "PUT",
        &format!("{path}/merge"),
        json!({"sha":current["sha"],"merge_method":method}),
    );
    let after = get(api, &path).context("Merge outcome unknown. Reload the pull request.")?;
    Ok(
        json!({"merged":after["merged"]==true,"pull":compact(&after),"error":result.err().map(|e|e.to_string())}),
    )
}

#[cfg(test)]
mod session_tests {
    use super::*;
    #[test]
    fn rotation_and_legacy_tokens() -> Result<()> {
        let initial = json!({"access_token":"a","refresh_token":"r","expires_in":600});
        let saved = serde_json::to_string(&Session::from_response("client", &initial, 0)?)?;
        for (value, expected) in [("pat", "pat"), (&saved, "a")] {
            assert_eq!(
                resolve_session(value, 100, |_| panic!())?,
                (expected.into(), None)
            );
        }
        let (token, updated) = resolve_session(&saved, 520, |body| {
            assert_eq!(
                body,
                json!({"client_id":"client","grant_type":"refresh_token","refresh_token":"r"})
            );
            Ok(json!({"access_token":"b","refresh_token":"next","expires_in":600}))
        })?;
        assert_eq!(token, "b");
        let rotated: Session = serde_json::from_str(&updated.unwrap())?;
        assert_eq!(rotated.refresh_token, "next");
        assert_eq!(rotated.expires, 1120);
        assert!(resolve_session(&saved, 601, |_| Ok(json!({"error":"expired"}))).is_err());
        Ok(())
    }
}
