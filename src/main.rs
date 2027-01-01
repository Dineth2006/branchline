#![cfg_attr(
    all(windows, not(any(debug_assertions, feature = "smoke-test"))),
    windows_subsystem = "windows"
)]
#[cfg(all(feature = "desktop", windows))]
mod update;
#[cfg(feature = "desktop")]
#[tauri::command]
async fn request(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    service: tauri::State<'_, std::sync::Arc<branchline::service::Service>>,
    op: String,
    q: serde_json::Value,
) -> Result<serde_json::Value, String> {
    #[cfg(any(debug_assertions, feature = "smoke-test"))]
    if op == "smoke_result" && std::env::args().any(|a| a == "--smoke-test") {
        println!("Smoke result: {q}");
        app.exit(if q["ok"] == true { 0 } else { 1 });
        return Ok(q);
    }
    #[cfg(any(debug_assertions, feature = "smoke-test"))]
    if op == "smoke_reviews" && std::env::args().any(|a| a == "--smoke-test") {
        use tauri::Manager;
        return Ok(serde_json::json!(
            app.webview_windows()
                .values()
                .filter(|w| w.label().starts_with("review-")
                    && w.title().is_ok_and(|t| t.starts_with("Branchline · ")))
                .count()
        ));
    }
    if op == "openReview" && window.label() == "main" {
        // Pass only the review selection. Each window reads its own Git data.
        let seed = serde_json::to_string(&q.to_string()).map_err(|e| e.to_string())?;
        let hidden = cfg!(any(debug_assertions, feature = "smoke-test"))
            && std::env::args().any(|a| a == "--smoke-test");
        tauri::WebviewWindowBuilder::new(
            &app,
            format!("review-{}", uuid::Uuid::new_v4()),
            tauri::WebviewUrl::App("index.html".into()),
        )
        .initialization_script(format!("window.branchlineReview = JSON.parse({seed});"))
        .title("Opening comparison…")
        .inner_size(780., 740.)
        .min_inner_size(420., 320.)
        .resizable(true)
        .visible(!hidden)
        .build()
        .map_err(|e| e.to_string())?;
        return Ok(serde_json::Value::Null);
    }
    if window.label().starts_with("review-") {
        match op.as_str() {
            "reviewTitle" => {
                let title = q["title"].as_str().unwrap_or("Comparison");
                window
                    .set_title(&format!("Branchline · {title}"))
                    .map_err(|e| e.to_string())?;
                return Ok(serde_json::Value::Null);
            }
            "closeReview" => {
                window.close().map_err(|e| e.to_string())?;
                return Ok(serde_json::Value::Null);
            }
            "inspect" | "compare" | "visit" => (),
            _ => return Err("This comparison window is read-only.".into()),
        }
    }
    if op == "version" {
        return Ok(serde_json::json!(env!("CARGO_PKG_VERSION")));
    }
    #[cfg(windows)]
    if matches!(op.as_str(), "checkUpdate" | "installUpdate") && window.label() == "main" {
        use tauri::Manager;
        #[cfg(any(debug_assertions, feature = "smoke-test"))]
        if std::env::args().any(|a| a == "--smoke-test") {
            return Ok(serde_json::json!({"current":env!("CARGO_PKG_VERSION")}));
        }
        let install = op == "installUpdate";
        let version = if install {
            if app.webview_windows().len() > 1 || service.has_active_work() {
                return Err(
                    "Close comparison windows and finish Git operations before updating.".into(),
                );
            }
            Some(q["version"].as_str().ok_or("Missing version")?.to_owned())
        } else {
            None
        };
        let cache = app
            .path()
            .app_cache_dir()
            .map_err(|e| e.to_string())?
            .join("updates");
        let result = tauri::async_runtime::spawn_blocking(move || update::run(version, &cache))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| format!("{e:#}"))?;
        if install {
            app.exit(0);
        }
        return Ok(result);
    }
    if op == "saveExport" {
        return save_export(q).await;
    }
    if op == "chooseFolder" {
        return Ok(serde_json::json!(
            rfd::AsyncFileDialog::new()
                .pick_folder()
                .await
                .map(|f| f.path().to_path_buf())
        ));
    }
    if op == "visit" {
        let url = q["url"].as_str().unwrap_or_default();
        if !url.starts_with("https://github.com/") || url.contains(['\\', '\r', '\n', '"', ' ']) {
            return Err("Expected a GitHub link".into());
        }
        open::that(url).map_err(|e| e.to_string())?;
        return Ok(serde_json::Value::Null);
    }
    let core = service.inner().clone();
    tauri::async_runtime::spawn_blocking(move || core.request(&op, q).map_err(|e| format!("{e:#}")))
        .await
        .map_err(|e| e.to_string())?
}
#[cfg(feature = "desktop")]
async fn save_export(q: serde_json::Value) -> Result<serde_json::Value, String> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let (ext, description) = match q["format"].as_str() {
        Some("png") => ("png", "PNG image"),
        Some("md") => ("md", "Markdown brief"),
        Some("json") => ("json", "Branchline plan"),
        _ => return Err("Unknown export format".into()),
    };
    let name: String = q["name"]
        .as_str()
        .unwrap_or("graph")
        .chars()
        .filter(|c| c.is_alphanumeric() || "-_".contains(*c))
        .take(72)
        .collect();
    let filename = format!("branchline-{name}.{ext}");
    let data = q["data"].as_str().ok_or("Missing export data")?;
    let bytes = if ext == "png" {
        let image = STANDARD.decode(data).map_err(|_| "Invalid image data")?;
        if !image.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err("Could not render graph".into());
        }
        image
    } else {
        data.as_bytes().to_vec()
    };
    #[cfg(any(debug_assertions, feature = "smoke-test"))]
    if std::env::args().any(|a| a == "--smoke-test") {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let path = dir.path().join(filename);
        rfd::FileHandle::from(path.clone())
            .write(&bytes)
            .await
            .map_err(|e| e.to_string())?;
        if ext == "json" {
            branchline::plan::Plan::import(data).map_err(|e| e.to_string())?;
        }
        return Ok(serde_json::json!(
            std::fs::read(path).map_err(|e| e.to_string())? == bytes
        ));
    }
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title("Export from Branchline")
        .add_filter(description, &[ext])
        .set_file_name(filename)
        .save_file()
        .await
    else {
        return Ok(serde_json::Value::Null);
    };
    if !file
        .path()
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case(ext))
    {
        return Err(format!("Choose a file ending in .{ext}"));
    }
    file.write(&bytes)
        .await
        .map_err(|e| format!("Could not save export. {e}"))?;
    Ok(serde_json::json!(true))
}
fn main() {
    #[cfg(feature = "desktop")]
    {
        use tauri::Manager;
        tauri::Builder::default()
            .setup(|app| {
                #[cfg(windows)]
                if let Ok(cache) = app.path().app_cache_dir() {
                    let _ = std::fs::remove_file(cache.join("updates/Branchline-Setup.exe"));
                }
                let dir = app.path().app_local_data_dir()?;
                #[cfg(any(debug_assertions, feature = "smoke-test"))]
                let dir = if std::env::args().any(|a| a == "--smoke-test") {
                    let temp = tempfile::tempdir()?;
                    let folder = temp.path().to_path_buf();
                    let repo = folder.join("smoke");
                    std::fs::create_dir(&repo)?;
                    branchline::git::run(&repo, &["init", "-b", "main"], &[], true, 4096)?
                        .checked()?;
                    branchline::git::run(
                        &repo,
                        &[
                            "-c",
                            "user.name=Fixture",
                            "-c",
                            "user.email=test@example.invalid",
                            "-c",
                            "commit.gpgsign=false",
                            "-c",
                            if cfg!(windows) {
                                "core.hooksPath=NUL"
                            } else {
                                "core.hooksPath=/dev/null"
                            },
                            "commit",
                            "--allow-empty",
                            "-m",
                            "hello",
                        ],
                        &[],
                        true,
                        4096,
                    )?
                    .checked()?;
                    branchline::store::update(&folder, |d| d.register(Some(&repo), None, None))?;
                    app.manage(temp);
                    let window = app.get_webview_window("main").unwrap();
                    window.hide()?;
                    let handle = app.handle().clone();
                    std::thread::spawn(move || {
                        for _ in 0..120 {
                            std::thread::sleep(std::time::Duration::from_millis(250));

                            let _ = window.eval(include_str!("../tests/smoke.js"));
                        }
                        eprintln!("WebView smoke test timed out");
                        handle.exit(1);
                    });
                    folder
                } else {
                    dir
                };
                app.manage(std::sync::Arc::new(branchline::service::Service::new(dir)));
                Ok(())
            })
            .invoke_handler(tauri::generate_handler![request])
            .run(tauri::generate_context!())
            .expect("Start Branchline");
    }
}
