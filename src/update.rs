use anyhow::{Context, Result, ensure};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
};
use ed25519_dalek::{Signature, VerifyingKey};
use reqwest::blocking::Client;
use semver::Version;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    path::Path,
    process::Command,
    time::Duration,
};

const ROOT: &str = "https://github.com/Dineth2006/branchline/releases/download";
const LATEST: &str = "https://api.github.com/repos/Dineth2006/branchline/releases/latest";
const CURRENT: &str = env!("CARGO_PKG_VERSION");
const LIMIT: u64 = 96 * 1024 * 1024;

#[derive(serde::Deserialize)]
struct Manifest {
    version: String,
    notes: String,
    sha256: String,
}
fn verify(bytes: &[u8], version: &str, key: &VerifyingKey) -> Result<Manifest> {
    #[derive(serde::Deserialize)]
    struct Envelope {
        payload: String,
        signature: String,
    }
    let envelope: Envelope = serde_json::from_slice(bytes)?;
    let sig = Signature::from_slice(&STANDARD.decode(envelope.signature)?)?;
    key.verify_strict(envelope.payload.as_bytes(), &sig)
        .context("Invalid Branchline update signature")?;
    let m: Manifest = serde_json::from_str(&envelope.payload)?;
    ensure!(
        m.version == version,
        "Update version does not match the release"
    );
    Ok(m)
}
fn public_key() -> Result<VerifyingKey> {
    let bytes = URL_SAFE_NO_PAD.decode(include_str!("../installer/update.pub").trim())?;
    Ok(VerifyingKey::from_bytes(
        &bytes
            .try_into()
            .map_err(|_| anyhow::anyhow!("Invalid update key"))?,
    )?)
}
fn newer(tag: &str) -> Result<Option<String>> {
    let v = Version::parse(tag.strip_prefix('v').context("Invalid release tag")?)?;
    ensure!(
        v.pre.is_empty() && v.build.is_empty(),
        "Expected a stable release"
    );
    Ok((v > Version::parse(CURRENT)?).then(|| v.to_string()))
}
fn download(client: &Client, url: &str, limit: u64) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    client
        .get(url)
        .send()?
        .error_for_status()?
        .take(limit + 1)
        .read_to_end(&mut data)?;
    ensure!(data.len() as u64 <= limit, "Update exceeds size limit");
    Ok(data)
}
fn check_package(bytes: &[u8], manifest: &Manifest) -> Result<()> {
    ensure!(
        format!("{:x}", Sha256::digest(bytes)) == manifest.sha256,
        "Installer failed integrity verification"
    );
    Ok(())
}

pub fn run(install: Option<String>, cache: &Path) -> Result<Value> {
    let client = Client::builder()
        .user_agent(concat!("Branchline/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(90))
        .build()?;
    let latest: Value = serde_json::from_slice(&download(&client, LATEST, 512 * 1024)?)?;
    let Some(v) = newer(latest["tag_name"].as_str().context("Release tag missing")?)? else {
        ensure!(install.is_none(), "Update withdrawn. Check again.");
        return Ok(json!({"current":CURRENT}));
    };
    let root = format!("{ROOT}/v{v}");
    let m = verify(
        &download(
            &client,
            &format!("{root}/branchline-update.json"),
            64 * 1024,
        )?,
        &v,
        &public_key()?,
    )?;
    if let Some(expected) = install {
        ensure!(
            v == expected,
            "The release changed. Check again before updating."
        );
        let bytes = download(
            &client,
            &format!("{root}/Branchline-{v}-x64-Setup.exe"),
            LIMIT,
        )?;
        check_package(&bytes, &m)?;
        std::fs::create_dir_all(cache)?;
        let mut temp = tempfile::Builder::new()
            .prefix("Branchline-")
            .suffix(".exe")
            .tempfile_in(cache)?;
        temp.write_all(&bytes)?;
        temp.as_file().sync_all()?;
        let path = cache.join("Branchline-Setup.exe");
        drop(temp.persist(&path)?);
        Command::new(&path)
            .arg("--update")
            .arg(std::process::id().to_string())
            .spawn()
            .context("Cannot launch installer")?;
        // Windows locks the running setup. The next launch cleans up the staged file.
    }
    Ok(json!({"current":CURRENT,"version":v,"notes":m.notes}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stable_upgrade_only() {
        assert!(newer("v0.1.0").unwrap().is_none());
        assert!(newer(&format!("v{CURRENT}")).unwrap().is_none());
        assert!(newer("v999.0.0").unwrap().is_some());
        assert!(newer("v999.0.0-beta").is_err());
        assert!(newer("../setup").is_err());
    }
    #[test]
    fn signed_version_and_installer() {
        use ed25519_dalek::{Signer, SigningKey};
        let key = SigningKey::from_bytes(&[7; 32]);
        let payload=json!({"version":"1.0.0","notes":"test","sha256":format!("{:x}",Sha256::digest(b"good"))}).to_string();
        let signature = STANDARD.encode(key.sign(payload.as_bytes()).to_bytes());
        let mut env = json!({"payload":payload,"signature":signature});
        let bytes = env.to_string();
        let m = verify(bytes.as_bytes(), "1.0.0", &key.verifying_key()).unwrap();
        check_package(b"good", &m).unwrap();
        assert!(check_package(b"changed", &m).is_err());
        assert!(verify(bytes.as_bytes(), "2.0.0", &key.verifying_key()).is_err());
        assert!(verify(bytes.as_bytes(), "1.0.0", &public_key().unwrap()).is_err());
        env["payload"] = json!("{}");
        assert!(verify(env.to_string().as_bytes(), "1.0.0", &key.verifying_key()).is_err());
    }
    #[test]
    #[ignore = "Read the public GitHub update feed without downloading setup"]
    fn live_feed() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let info = run(None, dir.path())?;
        assert_eq!(info["current"], CURRENT);
        assert_eq!(std::fs::read_dir(dir.path())?.count(), 0);
        Ok(())
    }
    #[test]
    #[ignore = "Run after signing the actual release"]
    fn release_files() -> Result<()> {
        let m = verify(
            &std::fs::read("dist/branchline-update.json")?,
            CURRENT,
            &public_key()?,
        )?;
        check_package(
            &std::fs::read(format!("dist/Branchline-{CURRENT}-x64-Setup.exe"))?,
            &m,
        )
    }
}
